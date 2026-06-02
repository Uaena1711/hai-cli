import { Command } from "commander";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initCommand } from "./commands/init.js";
import { updateCommand } from "./commands/update.js";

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
  .action(initCommand);

program
  .command("update")
  .description("Refresh ./.claude content, warn on locally modified files")
  .option("-f, --force", "overwrite all files without prompting")
  .action(updateCommand);

await program.parseAsync(process.argv);
