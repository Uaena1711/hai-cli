import { createReadStream } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, isAbsolute } from "node:path";
import fs from "fs-extra";
import { COPY_DIRS } from "./constants.js";

export type Manifest = {
  version: string;
  installedAt: string;
  sourceCommit: string;
  files: Record<string, string>;
};

const MANIFEST_VERSION = "0.1.0";

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve("sha256:" + hash.digest("hex")))
      .on("error", reject);
  });
}

export async function walkFiles(
  root: string,
  relPrefix: string,
): Promise<Array<{ abs: string; rel: string }>> {
  const out: Array<{ abs: string; rel: string }> = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const e of entries) {
    const abs = join(root, e.name);
    const rel = `${relPrefix}/${e.name}`;
    if (e.isDirectory()) out.push(...(await walkFiles(abs, rel)));
    else if (e.isFile()) out.push({ abs, rel });
  }
  return out;
}

/**
 * Build a manifest of the files hai owns. Pass `onlyRel` (the set of paths that came
 * from the source repo) so the manifest records ONLY hai-installed files — never local
 * skills the user added under .claude/. Without it, a later `update` would adopt those
 * local files and then delete them as "not in source". Omit `onlyRel` only for legacy
 * full-tree behavior.
 */
export async function buildManifest(
  claudeDir: string,
  sourceCommit: string,
  onlyRel?: Set<string>,
): Promise<Manifest> {
  const files: Record<string, string> = {};
  for (const sub of COPY_DIRS) {
    const root = join(claudeDir, sub);
    if (!(await fs.pathExists(root))) continue;
    for (const { abs, rel } of await walkFiles(root, sub)) {
      if (onlyRel && !onlyRel.has(rel)) continue;
      files[rel] = await sha256File(abs);
    }
  }
  return { version: MANIFEST_VERSION, installedAt: new Date().toISOString(), sourceCommit, files };
}

/**
 * A manifest path is trusted to drive file deletion, so it must be a plain relative
 * path strictly inside a COPY_DIR. `startsWith("skills/")` is NOT enough — it accepts
 * `skills/../../etc/x`, which `path.join` collapses into an out-of-tree absolute path.
 * Reject absolute paths, backslashes (Windows sep), and any `.`/`..`/empty segment.
 */
export function isSafeRelPath(rel: string): boolean {
  if (typeof rel !== "string" || rel.length === 0) return false;
  if (isAbsolute(rel) || rel.includes("\\") || rel.includes("\0")) return false;
  const segs = rel.split("/");
  if (segs.some((s) => s === "" || s === "." || s === "..")) return false;
  return COPY_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`));
}

export async function readManifest(path: string): Promise<Manifest> {
  const parsed = JSON.parse(await readFile(path, "utf8")) as Manifest;
  if (!parsed.files || typeof parsed.files !== "object") {
    throw new Error("Manifest has no files map");
  }
  for (const rel of Object.keys(parsed.files)) {
    if (!isSafeRelPath(rel)) {
      throw new Error(`Manifest contains unsafe path: ${rel}`);
    }
  }
  return parsed;
}

export async function writeManifest(path: string, manifest: Manifest): Promise<void> {
  await writeFile(path, JSON.stringify(manifest, null, 2) + "\n", "utf8");
}
