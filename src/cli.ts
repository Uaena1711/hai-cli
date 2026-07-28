import { Command } from "commander";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initCommand } from "./commands/init.js";
import { updateCommand } from "./commands/update.js";
import { loginCommand, logoutCommand } from "./commands/login.js";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(
  readFileSync(resolve(here, "..", "package.json"), "utf8"),
) as { version: string };

const program = new Command();

program
  .name("hai")
  .description("Distribute Claude Code skills + agents into ./.claude")
  .version(pkg.version);

program
  .command("init")
  .description("Clone hai-skills into ./.claude (skills + agents)")
  .option("-f, --force", "overwrite existing files without prompting")
  .action(initCommand);

program
  .command("update")
  .description("Refresh ./.claude content, warn on locally modified files")
  .option("-f, --force", "overwrite all files without prompting")
  .action(updateCommand);

program
  .command("login")
  .description("Save a GitHub token (paste, hidden) so `hai init` works anywhere")
  .action(loginCommand);

program
  .command("logout")
  .description("Remove the saved GitHub token")
  .action(logoutCommand);

try {
  await program.parseAsync(process.argv);
} catch (err) {
  // Last-resort handler: print a clean message, never a raw stack trace, and scrub
  // any auth header that might ride along in a git error message.
  const raw = err instanceof Error ? err.message : String(err);
  const safe = raw.replace(/Authorization: Basic \S+/gi, "Authorization: Basic [REDACTED]");
  console.error(safe);
  process.exit(1);
}
