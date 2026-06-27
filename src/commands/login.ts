import { SKILLS_REPO_HTTPS } from "../lib/constants.js";
import { canReachRepo } from "../lib/git.js";
import {
  storeToken,
  clearToken,
  tokenFromEnv,
  tokenAuthEnv,
  CONFIG_FILE_PATH,
} from "../lib/auth.js";
import { promptHidden } from "../lib/prompt.js";

export async function loginCommand(): Promise<void> {
  const envToken = tokenFromEnv();
  const token =
    envToken ?? (await promptHidden("Paste your GitHub token (input hidden): ")).trim();

  if (!token) {
    console.error("No token provided.");
    process.exitCode = 1;
    return;
  }
  if (/\s/.test(token)) {
    console.error("Token contains whitespace — paste only the token value.");
    process.exitCode = 1;
    return;
  }

  process.stdout.write("Validating token... ");
  const res = await canReachRepo(SKILLS_REPO_HTTPS, tokenAuthEnv(token));
  if (!res.ok) {
    console.log("failed.");
    if (res.reason === "network") {
      console.error("Couldn't reach GitHub — check your network connection and retry.");
    } else {
      console.error(
        "Token cannot read the skills repo. Ensure it has read access (classic: 'repo'; fine-grained: Contents → Read).",
      );
    }
    process.exitCode = 1;
    return;
  }
  console.log("ok.");

  if (envToken) {
    console.log(
      "Token came from an environment variable — leaving it there (not saved to disk).",
    );
    return;
  }

  await storeToken(token);
  console.log(`✓ Saved token to ${CONFIG_FILE_PATH} (mode 0600). \`hai init\` now works anywhere.`);
}

export async function logoutCommand(): Promise<void> {
  const removed = await clearToken();
  console.log(
    removed
      ? `✓ Removed saved GitHub token from ${CONFIG_FILE_PATH}.`
      : "No saved token to remove.",
  );
  if (tokenFromEnv()) {
    console.log("Note: a token is still set via an environment variable.");
  }
}
