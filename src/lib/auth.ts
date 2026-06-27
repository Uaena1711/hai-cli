import { homedir } from "node:os";
import { join } from "node:path";
import fs from "fs-extra";
import { SKILLS_REPO, SKILLS_REPO_HTTPS } from "./constants.js";

const CONFIG_DIR = join(homedir(), ".hai");
export const CONFIG_FILE_PATH = join(CONFIG_DIR, "config.json");

// Checked in priority order. Env always wins over the stored token.
const TOKEN_ENV_VARS = ["HAI_GITHUB_TOKEN", "GITHUB_TOKEN", "GH_TOKEN"];

type Config = { githubToken?: string };

export function tokenFromEnv(): string | undefined {
  for (const name of TOKEN_ENV_VARS) {
    const value = process.env[name];
    if (value && value.trim()) return value.trim();
  }
  return undefined;
}

async function readConfig(): Promise<Config> {
  try {
    return JSON.parse(await fs.readFile(CONFIG_FILE_PATH, "utf8")) as Config;
  } catch {
    return {};
  }
}

export async function readStoredToken(): Promise<string | undefined> {
  const token = (await readConfig()).githubToken?.trim();
  return token || undefined;
}

export async function storeToken(token: string): Promise<void> {
  await fs.ensureDir(CONFIG_DIR);
  await fs.chmod(CONFIG_DIR, 0o700).catch(() => {});
  const config = await readConfig();
  config.githubToken = token.trim();
  const data = JSON.stringify(config, null, 2) + "\n";

  // Write to a fresh temp file with 0600, assert the mode (do NOT swallow — a failure
  // here means the token would sit world-readable, so surface it), then atomically
  // rename over the target. rename replaces the name itself, so it never writes
  // through a pre-existing symlink at CONFIG_FILE_PATH.
  const tmpFile = join(CONFIG_DIR, `.config.json.tmp-${process.pid}`);
  try {
    await fs.writeFile(tmpFile, data, { mode: 0o600 });
    await fs.chmod(tmpFile, 0o600);
    await fs.rename(tmpFile, CONFIG_FILE_PATH);
  } catch (err) {
    await fs.remove(tmpFile).catch(() => {});
    throw err;
  }
}

export async function clearToken(): Promise<boolean> {
  const config = await readConfig();
  if (!config.githubToken) return false;
  delete config.githubToken;
  if (Object.keys(config).length === 0) {
    await fs.remove(CONFIG_FILE_PATH);
  } else {
    await fs.writeFile(CONFIG_FILE_PATH, JSON.stringify(config, null, 2) + "\n", {
      mode: 0o600,
    });
  }
  return true;
}

export type GitAuth = { url: string; env: Record<string, string> };

/**
 * Inject the token via git config env vars (NOT the clone URL or argv), so it stays
 * out of the command line (`ps aux`) and is never persisted to the cloned repo's
 * .git/config. This is the same mechanism actions/checkout uses. (The value still
 * lives in the git child's environment for the clone's duration, readable only by
 * the same user — who can already read ~/.hai/config.json.)
 */
export function tokenAuthEnv(token: string): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraheader",
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

/** Decide how to reach the skills repo: token over HTTPS if available, else SSH. */
export async function resolveGitAuth(): Promise<GitAuth> {
  const token = tokenFromEnv() ?? (await readStoredToken());
  if (token) return { url: SKILLS_REPO_HTTPS, env: tokenAuthEnv(token) };
  return { url: SKILLS_REPO, env: { GIT_TERMINAL_PROMPT: "0" } };
}
