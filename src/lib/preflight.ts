import { lstat, readlink, stat } from "node:fs/promises";
import { join } from "node:path";
import { COPY_DIRS } from "./constants.js";

/**
 * Something already sitting at a path hai installs into, in a shape hai refuses to
 * touch. Reported, never repaired automatically — every shape here is something the
 * user (or another tool) put there on purpose.
 */
export type Blocker = {
  /** Path as the user sees it, e.g. ".claude/skills". */
  path: string;
  /** What was found there. */
  found: string;
  /** Concrete ways out, in the order we'd suggest trying them. */
  fixes: string[];
};

async function lstatOrNull(path: string) {
  return lstat(path).catch(() => null);
}

/**
 * Inspect every path `hai init`/`hai update` would write into and report the ones it
 * refuses to write into. Read-only: creates nothing, changes nothing.
 *
 * The rule for `.claude/<skills|agents>` is deliberately blunt — it must be a real
 * directory or absent. A symlink there means the project points its skills somewhere
 * else in the tree (commonly a directory it tracks in git), and following it would
 * dump hundreds of third-party files into a location hai does not own. Refusing with
 * guidance is always better than installing into the wrong place.
 *
 * `.claude` itself MAY be a symlink to a directory: relocating the whole Claude config
 * dir is a coherent, deliberate setup, and the relocated dir is still the config dir
 * hai was asked to install into. Only the install targets underneath it are refused.
 */
export async function findInstallBlockers(cwd: string): Promise<Blocker[]> {
  const blockers: Blocker[] = [];
  const claudeDir = join(cwd, ".claude");

  const claudeLink = await lstatOrNull(claudeDir);
  if (claudeLink) {
    const resolved = await stat(claudeDir).catch(() => null);
    if (!resolved?.isDirectory()) {
      blockers.push({
        path: ".claude",
        found: claudeLink.isSymbolicLink()
          ? `is a symlink to ${await readlink(claudeDir).catch(() => "?")}, which is ${
              resolved ? "not a directory" : "missing"
            }`
          : "is a file, not a directory",
        fixes: [
          "move it aside:  mv .claude .claude.bak",
          "or run hai from the project root you meant to install into",
        ],
      });
      // Nothing underneath a non-directory is worth inspecting.
      return blockers;
    }
  }

  for (const sub of COPY_DIRS) {
    const dest = join(claudeDir, sub);
    const link = await lstatOrNull(dest);
    if (!link) continue; // absent — hai will create it

    if (link.isSymbolicLink()) {
      const target = await readlink(dest).catch(() => "?");
      const alive = await stat(dest).catch(() => null);
      blockers.push({
        path: `.claude/${sub}`,
        found: alive
          ? `is a symlink to ${target}`
          : `is a broken symlink to ${target} (target does not exist)`,
        fixes: alive
          ? [
              `hai will not write through it — the ${sub} would land in ${target}, which this project manages itself`,
              `remove the link to let hai manage them here:  rm .claude/${sub}`,
              `or keep the link and manage those ${sub} where they actually live`,
            ]
          : [
              `remove the broken link:  rm .claude/${sub}`,
              "or repair it so it points at a real directory",
            ],
      });
    } else if (!link.isDirectory()) {
      blockers.push({
        path: `.claude/${sub}`,
        found: "is a file, not a directory",
        fixes: [`move it aside:  mv .claude/${sub} .claude/${sub}.bak`],
      });
    }
  }

  return blockers;
}

/** Render blockers as an actionable error: what, where, and what to do about it. */
export function formatBlockers(blockers: Blocker[], command: string): string {
  const lines = [
    blockers.length === 1
      ? `${command}: refusing to install — 1 path in ./.claude is not a plain directory:`
      : `${command}: refusing to install — ${blockers.length} paths in ./.claude are not plain directories:`,
    "",
  ];
  for (const b of blockers) {
    lines.push(`  ${b.path} ${b.found}`);
    for (const fix of b.fixes) lines.push(`    - ${fix}`);
    lines.push("");
  }
  lines.push(`Nothing was changed. Fix the above, then re-run \`${command}\`.`);
  return lines.join("\n");
}
