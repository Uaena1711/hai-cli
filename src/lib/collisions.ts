import { join } from "node:path";
import fs from "fs-extra";
import { sha256File } from "./manifest.js";

export type Collision = {
  rel: string;
  /** "local": a file hai never installed. "edited": one hai installed, since changed. */
  kind: "local" | "edited";
};

/**
 * Find destination files that an install would overwrite but whose current content hai
 * did not write: a local file of the user's sharing a name with an incoming one
 * ("local"), or a hai-installed file they have since edited ("edited"). Pass the
 * manifest's file map as `owned`; an empty map means hai owns nothing yet.
 *
 * Read-only. Callers must resolve these before the first write so that declining still
 * means nothing changed.
 */
export async function findCollisions(
  claudeDir: string,
  sourceRel: Iterable<string>,
  owned: Record<string, string>,
): Promise<Collision[]> {
  const out: Collision[] = [];
  for (const rel of sourceRel) {
    const abs = join(claudeDir, rel);
    if (!(await fs.pathExists(abs))) continue;
    const expected = owned[rel];
    if (!expected) {
      out.push({ rel, kind: "local" });
    } else if ((await sha256File(abs)) !== expected) {
      out.push({ rel, kind: "edited" });
    }
  }
  return out;
}
