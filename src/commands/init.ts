import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SKILLS_REPO, COPY_DIRS } from "../lib/constants.js";
import { shallowClone } from "../lib/git.js";
import { ensureClaudeDir, copyDir, countEntries } from "../lib/fs.js";
import { AuthError } from "../lib/errors.js";

const SSH_HELP_URL =
  "https://docs.github.com/en/authentication/connecting-to-github-with-ssh";

export async function initCommand(): Promise<void> {
  const cwd = process.cwd();
  const claudeDir = await ensureClaudeDir(cwd);
  const tmp = await mkdtemp(join(tmpdir(), "hai-"));

  try {
    console.log("Cloning skills...");
    await shallowClone(SKILLS_REPO, join(tmp, "repo"));

    const counts: Record<string, number> = {};
    for (const sub of COPY_DIRS) {
      const src = join(tmp, "repo", sub);
      const dest = join(claudeDir, sub);
      await copyDir(src, dest);
      counts[sub] = await countEntries(dest);
    }

    const summary = COPY_DIRS.map((d) => `${counts[d]} ${d}`).join(", ");
    console.log(`✓ Installed ${summary} into ${claudeDir}`);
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
