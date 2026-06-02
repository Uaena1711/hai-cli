import { createReadStream } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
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

export async function buildManifest(
  claudeDir: string,
  sourceCommit: string,
): Promise<Manifest> {
  const files: Record<string, string> = {};
  for (const sub of COPY_DIRS) {
    const root = join(claudeDir, sub);
    if (!(await fs.pathExists(root))) continue;
    for (const { abs, rel } of await walkFiles(root, sub)) {
      files[rel] = await sha256File(abs);
    }
  }
  return { version: MANIFEST_VERSION, installedAt: new Date().toISOString(), sourceCommit, files };
}

export async function readManifest(path: string): Promise<Manifest> {
  const parsed = JSON.parse(await readFile(path, "utf8")) as Manifest;
  for (const rel of Object.keys(parsed.files)) {
    if (!COPY_DIRS.some((d) => rel.startsWith(`${d}/`))) {
      throw new Error(`Manifest contains out-of-scope path: ${rel}`);
    }
  }
  return parsed;
}

export async function writeManifest(path: string, manifest: Manifest): Promise<void> {
  await writeFile(path, JSON.stringify(manifest, null, 2) + "\n", "utf8");
}
