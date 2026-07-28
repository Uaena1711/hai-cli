import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { COPY_DIRS } from "../lib/constants.js";
import { shallowClone, getHeadCommit } from "../lib/git.js";
import { resolveGitAuth } from "../lib/auth.js";
import { ensureClaudeDir, countEntries, ensureGitignore } from "../lib/fs.js";
import { buildManifest, readManifest, writeManifest, walkFiles } from "../lib/manifest.js";
import { findCollisions } from "../lib/collisions.js";
import { findInstallBlockers, formatBlockers } from "../lib/preflight.js";
import { confirmChoice } from "../lib/prompt.js";
import fs from "fs-extra";
import { AuthError, AUTH_HELP } from "../lib/errors.js";

const MANIFEST_FILE = ".hai-manifest.json";

export async function initCommand(opts: { force?: boolean } = {}): Promise<void> {
  const cwd = process.cwd();

  // Inspect the install paths BEFORE cloning or creating anything, so a refusal costs
  // no network and leaves no trace.
  const blockers = await findInstallBlockers(cwd);
  if (blockers.length > 0) {
    console.error(formatBlockers(blockers, "hai init"));
    process.exitCode = 1;
    return;
  }

  const claudeDir = await ensureClaudeDir(cwd);
  const tmp = await mkdtemp(join(tmpdir(), "hai-"));

  try {
    console.log("Cloning skills...");
    const repoDir = join(tmp, "repo");
    const auth = await resolveGitAuth();
    await shallowClone(auth.url, repoDir, auth.env);
    const sourceCommit = await getHeadCommit(repoDir);

    const sourceFiles = new Map<string, string>(); // rel -> abs inside the clone
    for (const sub of COPY_DIRS) {
      const src = join(repoDir, sub);
      if (!(await fs.pathExists(src))) continue;
      for (const { abs, rel } of await walkFiles(src, sub)) sourceFiles.set(rel, abs);
    }

    // Ask before clobbering anything hai did not write, and decide before the first
    // write so "abort" really does mean nothing changed.
    let skipSet = new Set<string>();
    const owned = await readManifest(join(claudeDir, MANIFEST_FILE)).then(
      (m) => m.files,
      () => ({}) as Record<string, string>,
    );
    const collisions = opts.force
      ? []
      : await findCollisions(claudeDir, sourceFiles.keys(), owned);
    if (collisions.length > 0) {
      console.log(`\n${collisions.length} existing file(s) would be overwritten:`);
      for (const c of collisions.slice(0, 20)) {
        const tag = c.kind === "local" ? "not from hai" : "locally edited";
        console.log(`  .claude/${c.rel}  (${tag})`);
      }
      if (collisions.length > 20) console.log(`  ... and ${collisions.length - 20} more`);
      const choice = await confirmChoice(
        "Choose:",
        [
          { key: "o", label: "overwrite them" },
          { key: "a", label: "abort" },
          { key: "s", label: "keep mine, install the rest" },
        ],
        "a",
      );
      if (choice === "a") {
        console.log("Aborted. No changes made.");
        process.exitCode = 1;
        return;
      }
      if (choice === "s") skipSet = new Set(collisions.map((c) => c.rel));
    }

    for (const [rel, srcAbs] of sourceFiles) {
      if (skipSet.has(rel)) continue;
      const destAbs = join(claudeDir, rel);
      await fs.ensureDir(dirname(destAbs));
      await fs.copy(srcAbs, destAbs, { overwrite: true });
    }

    const counts: Record<string, number> = {};
    for (const sub of COPY_DIRS) counts[sub] = await countEntries(join(claudeDir, sub));

    // Track ONLY the files we just installed from source — never any local skills the
    // user already had under .claude/ (else a later `update` would delete them). Files
    // we were asked to keep stay unowned for exactly the same reason.
    const installed = new Set([...sourceFiles.keys()].filter((rel) => !skipSet.has(rel)));
    const manifest = await buildManifest(claudeDir, sourceCommit, installed);
    await writeManifest(join(claudeDir, MANIFEST_FILE), manifest);

    const ignored = await ensureGitignore(cwd, ["plans/"]);

    const summary = COPY_DIRS.map((d) => `${counts[d]} ${d}`).join(", ");
    console.log(
      `✓ Installed ${summary} into ${claudeDir} (commit ${sourceCommit.slice(0, 7)})`,
    );
    if (skipSet.size > 0) console.log(`✓ Kept ${skipSet.size} existing local file(s)`);
    if (ignored.length) console.log(`✓ .gitignore: added ${ignored.join(", ")}`);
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
