import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COPY_DIRS } from "../lib/constants.js";
import { shallowClone, getHeadCommit } from "../lib/git.js";
import { resolveGitAuth } from "../lib/auth.js";
import { ensureClaudeDir, copyDir, countEntries, ensureGitignore } from "../lib/fs.js";
import { buildManifest, writeManifest } from "../lib/manifest.js";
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
    for (const sub of COPY_DIRS) {
      const src = join(repoDir, sub);
      const dest = join(claudeDir, sub);
      await copyDir(src, dest);
      counts[sub] = await countEntries(dest);
    }

    const manifest = await buildManifest(claudeDir, sourceCommit);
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
