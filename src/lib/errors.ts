export class AuthError extends Error {
  constructor(message = "Cannot access the skills repo") {
    super(message);
    this.name = "AuthError";
  }
}

const SSH_HELP_URL =
  "https://docs.github.com/en/authentication/connecting-to-github-with-ssh";

/** Shared guidance shown whenever a clone/fetch fails authentication. */
export const AUTH_HELP = [
  "Cannot access the private skills repo. Authenticate one of two ways:",
  "  1. Paste a GitHub token:  hai login   (works anywhere, no SSH key needed)",
  `  2. Or add an SSH key to GitHub:  ${SSH_HELP_URL}`,
  "",
  "Already ran `hai login`? An environment token (HAI_GITHUB_TOKEN, GITHUB_TOKEN,",
  "or GH_TOKEN) takes precedence and may be overriding it — unset it and retry.",
].join("\n");
