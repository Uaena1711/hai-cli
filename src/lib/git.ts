import { execa, ExecaError } from "execa";
import { AuthError } from "./errors.js";

const AUTH_FAILURE_PATTERNS = [
  // SSH
  /Permission denied \(publickey\)/i,
  /Could not read from remote repository/i,
  /Host key verification failed/i,
  // HTTPS / token
  /Authentication failed/i,
  /could not read Username/i,
  /terminal prompts disabled/i,
  /fatal: unable to access/i,
  /HTTP 40[13]/i,
  /remote: (Invalid|Bad) credentials/i,
  /repository '.*' not found/i,
];

function isAuthFailure(err: unknown): boolean {
  if (!(err instanceof ExecaError)) return false;
  const stderr = typeof err.stderr === "string" ? err.stderr : "";
  return AUTH_FAILURE_PATTERNS.some((re) => re.test(stderr));
}

// Trace vars make git/curl print request headers — including our Authorization
// header — to stderr. GIT_CURL_VERBOSE activates on ANY value (even "0"), so these
// must be REMOVED from the child env, not merely set off. We build the env
// explicitly (extendEnv: false) to guarantee that.
const TRACE_VARS = [
  "GIT_CURL_VERBOSE",
  "GIT_TRACE_CURL",
  "GIT_TRACE",
  "GIT_TRACE_PACKET",
  "GIT_TRACE_PACKET_DATA",
];

function childEnv(extraEnv: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of TRACE_VARS) delete env[k];
  return { ...env, GIT_TERMINAL_PROMPT: "0", ...extraEnv };
}

export async function shallowClone(
  url: string,
  dest: string,
  extraEnv: Record<string, string> = {},
): Promise<void> {
  try {
    await execa("git", ["clone", "--depth", "1", url, dest], {
      stderr: "pipe",
      stdout: "pipe",
      extendEnv: false,
      env: childEnv(extraEnv),
    });
  } catch (err) {
    if (isAuthFailure(err)) throw new AuthError();
    throw err;
  }
}

export async function getHeadCommit(repoPath: string): Promise<string> {
  const { stdout } = await execa("git", ["-C", repoPath, "rev-parse", "HEAD"]);
  return stdout.trim();
}

const NETWORK_FAILURE_PATTERNS = [
  /could not resolve host/i,
  /could not resolve proxy/i,
  /connection timed out/i,
  /failed to connect/i,
  /network is unreachable/i,
  /temporary failure in name resolution/i,
  /ENOTFOUND/i,
];

export type ReachResult = { ok: true } | { ok: false; reason: "auth" | "network" | "other" };

/** Probe access without cloning — used to validate a token during `hai login`. */
export async function canReachRepo(
  url: string,
  extraEnv: Record<string, string> = {},
): Promise<ReachResult> {
  try {
    await execa("git", ["ls-remote", url, "HEAD"], {
      stderr: "pipe",
      stdout: "pipe",
      extendEnv: false,
      env: childEnv(extraEnv),
    });
    return { ok: true };
  } catch (err) {
    const stderr =
      err instanceof ExecaError && typeof err.stderr === "string" ? err.stderr : "";
    if (NETWORK_FAILURE_PATTERNS.some((re) => re.test(stderr)))
      return { ok: false, reason: "network" };
    if (AUTH_FAILURE_PATTERNS.some((re) => re.test(stderr)))
      return { ok: false, reason: "auth" };
    return { ok: false, reason: "other" };
  }
}
