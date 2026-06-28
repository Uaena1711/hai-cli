import fs from "fs-extra";
import { readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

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

/**
 * Ensure `.gitignore` in `cwd` contains each pattern (one per line). Appends only the
 * missing ones under a `# hai-cli` marker; idempotent. Returns the patterns it added.
 * Never reorders or rewrites existing entries.
 */
export async function ensureGitignore(cwd: string, patterns: string[]): Promise<string[]> {
  const giPath = join(cwd, ".gitignore");
  let content = "";
  try {
    content = await fs.readFile(giPath, "utf8");
  } catch {
    content = "";
  }
  const existing = new Set(content.split("\n").map((l) => l.trim()));
  const missing = patterns.filter((p) => !existing.has(p.trim()));
  if (missing.length === 0) return [];

  let addition = "";
  if (content.length > 0 && !content.endsWith("\n")) addition += "\n";
  if (!content.includes("# hai-cli")) addition += "\n# hai-cli — generated working files\n";
  addition += missing.join("\n") + "\n";
  await fs.writeFile(giPath, content + addition, "utf8");
  return missing;
}

/**
 * After removing a file, delete any now-empty parent directories, walking up until
 * a non-empty dir or `stopAt` (exclusive). Keeps the tree tidy after upstream deletes.
 */
export async function removeEmptyParents(filePath: string, stopAt: string): Promise<void> {
  let dir = dirname(filePath);
  while (dir !== stopAt && dir.startsWith(stopAt + "/")) {
    const entries = await readdir(dir).catch(() => null);
    if (!entries || entries.length > 0) break;
    await fs.remove(dir);
    dir = dirname(dir);
  }
}
