import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import fs from "fs-extra";
import { COPY_DIRS } from "../lib/constants.js";
import { shallowClone, getHeadCommit } from "../lib/git.js";
import { resolveGitAuth } from "../lib/auth.js";
import { removeEmptyParents, ensureGitignore } from "../lib/fs.js";
import {
  buildManifest,
  readManifest,
  writeManifest,
  sha256File,
  walkFiles,
  type Manifest,
} from "../lib/manifest.js";
import { confirmChoice } from "../lib/prompt.js";
import { AuthError, AUTH_HELP } from "../lib/errors.js";

const MANIFEST_FILE = ".hai-manifest.json";

export async function updateCommand(opts: { force?: boolean } = {}): Promise<void> {
  const cwd = process.cwd();
  const claudeDir = join(cwd, ".claude");
  const manifestPath = join(claudeDir, MANIFEST_FILE);

  let manifest: Manifest;
  try {
    manifest = await readManifest(manifestPath);
  } catch (err) {
    if (!(await fs.pathExists(manifestPath))) {
      console.error(`No ${MANIFEST_FILE} found in ./.claude. Run \`hai init\` first.`);
    } else {
      // Manifest exists but is corrupt or tampered (e.g. an unsafe traversal path).
      // Surface the real reason rather than hiding it behind "run init".
      console.error(`Invalid ${MANIFEST_FILE}: ${err instanceof Error ? err.message : err}`);
    }
    process.exitCode = 1;
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), "hai-"));
  try {
    console.log("Cloning skills...");
    const repoDir = join(tmp, "repo");
    const auth = await resolveGitAuth();
    await shallowClone(auth.url, repoDir, auth.env);
    const newCommit = await getHeadCommit(repoDir);

    if (newCommit === manifest.sourceCommit && !opts.force) {
      console.log(`Already up to date (commit ${newCommit.slice(0, 7)}).`);
      return;
    }

    // What does the new source contain?
    const sourceFiles = new Map<string, string>(); // rel -> abs
    for (const sub of COPY_DIRS) {
      const srcRoot = join(repoDir, sub);
      if (!(await fs.pathExists(srcRoot))) continue;
      for (const { abs, rel } of await walkFiles(srcRoot, sub)) {
        sourceFiles.set(rel, abs);
      }
    }

    // Guard against mass deletion: a clone that yields no skills/agents (branch
    // rename, repo restructure, partial/sparse clone) would otherwise classify the
    // entire local install as "removed" and wipe it. Refuse rather than delete blind.
    if (sourceFiles.size === 0) {
      console.error(
        "Source clone contains no skills/agents — refusing to delete local files. Aborting.",
      );
      process.exitCode = 1;
      return;
    }

    // Classify files the manifest says we own.
    const modified: string[] = []; // still in source, locally edited -> overwrite candidate
    const removedClean: string[] = []; // gone from source, untouched locally -> safe to delete
    const removedModified: string[] = []; // gone from source, locally edited -> delete only on overwrite/force
    for (const [rel, expected] of Object.entries(manifest.files)) {
      const abs = join(claudeDir, rel);
      if (!(await fs.pathExists(abs))) continue; // already gone
      const actual = await sha256File(abs);
      const inSource = sourceFiles.has(rel);
      const isEdited = actual !== expected;
      if (inSource) {
        if (isEdited) modified.push(rel);
      } else if (isEdited) {
        removedModified.push(rel);
      } else {
        removedClean.push(rel);
      }
    }

    // Prompt only when a local edit is at stake (overwrite or upstream-delete).
    const atRisk = [...modified, ...removedModified];
    let skipSet = new Set<string>();
    if (atRisk.length > 0 && !opts.force) {
      console.log(`\n${atRisk.length} locally modified file(s):`);
      for (const m of atRisk.slice(0, 20)) {
        const tag = sourceFiles.has(m) ? "changed upstream" : "removed upstream";
        console.log(`  ${m}  (${tag})`);
      }
      if (atRisk.length > 20) console.log(`  ... and ${atRisk.length - 20} more`);
      const choice = await confirmChoice(
        "Choose:",
        [
          { key: "o", label: "overwrite/delete all" },
          { key: "a", label: "abort" },
          { key: "s", label: "keep my changes, update rest" },
        ],
        "a",
      );
      if (choice === "a") {
        console.log("Aborted. No changes made.");
        return;
      }
      if (choice === "s") skipSet = new Set(atRisk);
    }

    // Copy new/changed source files in.
    let copied = 0;
    for (const [rel, srcAbs] of sourceFiles) {
      if (skipSet.has(rel)) continue;
      const destAbs = join(claudeDir, rel);
      await fs.ensureDir(dirname(destAbs));
      await fs.copy(srcAbs, destAbs, { overwrite: true });
      copied++;
    }

    // Delete files that left the source. Clean ones always; edited ones only if not skipped.
    const toDelete = [...removedClean, ...removedModified.filter((r) => !skipSet.has(r))];
    let deleted = 0;
    for (const rel of toDelete) {
      const abs = join(claudeDir, rel);
      // Defense-in-depth: never delete outside .claude even if a path slipped past
      // manifest validation. Lexical containment check.
      if (abs !== claudeDir && !abs.startsWith(claudeDir + sep)) continue;
      await fs.remove(abs);
      await removeEmptyParents(abs, claudeDir);
      deleted++;
    }

    // Manifest tracks ONLY source files — local skills the user added stay invisible to
    // hai (never adopted, never deleted on a future update).
    const newManifest = await buildManifest(claudeDir, newCommit, new Set(sourceFiles.keys()));
    await writeManifest(manifestPath, newManifest);

    const ignored = await ensureGitignore(cwd, ["plans/"]);

    const parts = [`Updated ${copied} files`];
    if (ignored.length) parts.push(`gitignored ${ignored.join(", ")}`);
    if (deleted > 0) parts.push(`removed ${deleted}`);
    if (skipSet.size > 0) parts.push(`kept ${skipSet.size} local`);
    console.log(`✓ ${parts.join(", ")}. Source commit: ${newCommit.slice(0, 7)}`);
  } catch (err) {
    if (err instanceof AuthError) {
      console.error(AUTH_HELP);
      process.exitCode = 1;
      return;
    }
    throw err;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
