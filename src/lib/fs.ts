import fs from "fs-extra";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

export async function ensureClaudeDir(cwd: string): Promise<string> {
  const cwdStat = await stat(cwd).catch(() => null);
  if (!cwdStat || !cwdStat.isDirectory()) {
    throw new Error(`Current path is not a directory: ${cwd}`);
  }
  const claudeDir = join(cwd, ".claude");
  await fs.ensureDir(claudeDir);
  return claudeDir;
}

export async function copyDir(src: string, dest: string): Promise<void> {
  await fs.copy(src, dest, { overwrite: true, errorOnExist: false });
}

export async function countEntries(dir: string): Promise<number> {
  const exists = await fs.pathExists(dir);
  if (!exists) return 0;
  const entries = await readdir(dir);
  return entries.filter((name) => !name.startsWith(".")).length;
}
