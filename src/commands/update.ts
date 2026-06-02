import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import fs from "fs-extra";
import { SKILLS_REPO, COPY_DIRS } from "../lib/constants.js";
import { shallowClone, getHeadCommit } from "../lib/git.js";
import {
  buildManifest,
  readManifest,
  writeManifest,
  sha256File,
  walkFiles,
} from "../lib/manifest.js";
import { confirmChoice } from "../lib/prompt.js";
import { AuthError } from "../lib/errors.js";

const SSH_HELP_URL =
  "https://docs.github.com/en/authentication/connecting-to-github-with-ssh";
const MANIFEST_FILE = ".hai-manifest.json";

export async function updateCommand(opts: { force?: boolean } = {}): Promise<void> {
  const cwd = process.cwd();
  const claudeDir = join(cwd, ".claude");
  const manifestPath = join(claudeDir, MANIFEST_FILE);

  let manifest;
  try {
    manifest = await readManifest(manifestPath);
  } catch {
    console.error(
      `No ${MANIFEST_FILE} found in ./.claude. Run \`hai init\` first.`,
    );
    process.exitCode = 1;
    return;
  }

  const tmp = await mkdtemp(join(tmpdir(), "hai-"));
  try {
    console.log("Cloning skills...");
    const repoDir = join(tmp, "repo");
    await shallowClone(SKILLS_REPO, repoDir);
    const newCommit = await getHeadCommit(repoDir);

    if (newCommit === manifest.sourceCommit && !opts.force) {
      console.log(`Already up to date (commit ${newCommit.slice(0, 7)}).`);
      return;
    }

    const modified: string[] = [];
    for (const [rel, expected] of Object.entries(manifest.files)) {
      const abs = join(claudeDir, rel);
      if (!(await fs.pathExists(abs))) continue;
      const actual = await sha256File(abs);
      if (actual !== expected) modified.push(rel);
    }

    let skipSet = new Set<string>();
    if (modified.length > 0 && !opts.force) {
      console.log(`\n${modified.length} locally modified file(s):`);
      for (const m of modified.slice(0, 20)) console.log(`  ${m}`);
      if (modified.length > 20) console.log(`  ... and ${modified.length - 20} more`);
      const choice = await confirmChoice(
        "Choose:",
        [
          { key: "o", label: "overwrite all" },
          { key: "a", label: "abort" },
          { key: "s", label: "skip modified, update rest" },
        ],
        "a",
      );
      if (choice === "a") {
        console.log("Aborted. No changes made.");
        return;
      }
      if (choice === "s") skipSet = new Set(modified);
    }

    let copied = 0;
    for (const sub of COPY_DIRS) {
      const srcRoot = join(repoDir, sub);
      if (!(await fs.pathExists(srcRoot))) continue;
      for (const { abs, rel } of await walkFiles(srcRoot, sub)) {
        if (skipSet.has(rel)) continue;
        const destAbs = join(claudeDir, rel);
        await fs.ensureDir(dirname(destAbs));
        await fs.copy(abs, destAbs, { overwrite: true });
        copied++;
      }
    }

    const newManifest = await buildManifest(claudeDir, newCommit);
    await writeManifest(manifestPath, newManifest);
    const skipped = skipSet.size;
    console.log(
      skipped > 0
        ? `✓ Updated ${copied} files, skipped ${skipped} locally modified. Source commit: ${newCommit.slice(0, 7)}`
        : `✓ Updated ${copied} files. Source commit: ${newCommit.slice(0, 7)}`,
    );
  } catch (err) {
    if (err instanceof AuthError) {
      console.error(
        `Cannot access private skills repo. Add your SSH key to GitHub:\n  ${SSH_HELP_URL}`,
      );
      process.exitCode = 1;
      return;
    }
    throw err;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
