import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COPY_DIRS } from "../lib/constants.js";
import { shallowClone, getHeadCommit } from "../lib/git.js";
import { resolveGitAuth } from "../lib/auth.js";
import { ensureClaudeDir, copyDir, countEntries, ensureGitignore } from "../lib/fs.js";
import { buildManifest, writeManifest, walkFiles } from "../lib/manifest.js";
import fs from "fs-extra";
import { AuthError, AUTH_HELP } from "../lib/errors.js";

const MANIFEST_FILE = ".hai-manifest.json";

export async function initCommand(): Promise<void> {
  const cwd = process.cwd();
  const claudeDir = await ensureClaudeDir(cwd);
  const tmp = await mkdtemp(join(tmpdir(), "hai-"));

  try {
    console.log("Cloning skills...");
    const repoDir = join(tmp, "repo");
    const auth = await resolveGitAuth();
    await shallowClone(auth.url, repoDir, auth.env);
    const sourceCommit = await getHeadCommit(repoDir);

    const counts: Record<string, number> = {};
    const sourceRel = new Set<string>();
    for (const sub of COPY_DIRS) {
      const src = join(repoDir, sub);
      const dest = join(claudeDir, sub);
      await copyDir(src, dest);
      counts[sub] = await countEntries(dest);
      if (await fs.pathExists(src)) {
        for (const { rel } of await walkFiles(src, sub)) sourceRel.add(rel);
      }
    }

    // Track ONLY the files we just installed from source — never any local skills the
    // user already had under .claude/ (else a later `update` would delete them).
    const manifest = await buildManifest(claudeDir, sourceCommit, sourceRel);
    await writeManifest(join(claudeDir, MANIFEST_FILE), manifest);

    const ignored = await ensureGitignore(cwd, ["plans/"]);

    const summary = COPY_DIRS.map((d) => `${counts[d]} ${d}`).join(", ");
    console.log(
      `✓ Installed ${summary} into ${claudeDir} (commit ${sourceCommit.slice(0, 7)})`,
    );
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
