import { execa, ExecaError } from "execa";
import { AuthError } from "./errors.js";

const AUTH_FAILURE_PATTERNS = [
  /Permission denied \(publickey\)/i,
  /Could not read from remote repository/i,
  /Host key verification failed/i,
];

export async function shallowClone(url: string, dest: string): Promise<void> {
  try {
    await execa("git", ["clone", "--depth", "1", url, dest], {
      stderr: "pipe",
      stdout: "pipe",
      env: { GIT_TERMINAL_PROMPT: "0" },
    });
  } catch (err) {
    if (err instanceof ExecaError) {
      const stderr = typeof err.stderr === "string" ? err.stderr : "";
      if (AUTH_FAILURE_PATTERNS.some((re) => re.test(stderr))) {
        throw new AuthError();
      }
    }
    throw err;
  }
}

export async function getHeadCommit(repoPath: string): Promise<string> {
  const { stdout } = await execa("git", ["-C", repoPath, "rev-parse", "HEAD"]);
  return stdout.trim();
}
