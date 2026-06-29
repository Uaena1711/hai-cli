# hai-cli

CLI that distributes Claude Code skills + agents from a private GitHub repo (`Uaena1711/hai-skills`) into any project's `.claude/` directory.

## Install

```bash
npm i -g @sam1711/hai-cli
```

## Usage

```bash
hai init      # clone skills + agents into ./.claude
hai update    # refresh: pulls new files, removes ones deleted upstream, warns on local edits
hai login     # save a GitHub token (paste, hidden) so init/update work anywhere
hai logout    # remove the saved token
hai --version
```

## Authentication

The skills repo is private, so `hai` needs credentials. Two options:

1. **Token (works anywhere, no SSH key):** run `hai login` and paste a GitHub token
   with read access to `Uaena1711/hai-skills` (classic: `repo`; fine-grained:
   Contents → Read). It's stored at `~/.hai/config.json` (mode `0600`).
   You can also set `HAI_GITHUB_TOKEN` (or `GITHUB_TOKEN` / `GH_TOKEN`) in the
   environment — these **take precedence** over the saved token, so unset them if
   `hai login` seems ignored.
2. **SSH:** if no token is configured, `hai` falls back to cloning over SSH using
   your existing GitHub SSH key.

## How update handles changes

`hai update` reconciles `./.claude` with the latest skills:

- **New / changed files** are copied in.
- **Files removed upstream** are deleted locally (empty dirs are pruned).
- **Files you edited locally** are detected by hash; you're prompted to overwrite,
  abort, or keep your changes. `--force` skips the prompt and takes upstream wholesale.

Only files tracked in `./.claude/.hai-manifest.json` are ever touched — your own
files under `.claude/` (settings, etc.) are left alone.
