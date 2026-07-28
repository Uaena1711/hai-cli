# hai-cli

CLI that distributes Claude Code skills + agents from a private GitHub repo (`Uaena1711/hai-skills`) into any project's `.claude/` directory.

## Install

```bash
npm i -g @sam1711/hai-cli
```

## Usage

```bash
hai init      # clone skills + agents into ./.claude
hai init -f   # ... overwriting existing files without prompting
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

## Installing into an existing `.claude/`

`init` and `update` check what is already at each install path before cloning, and
refuse rather than install into something you set up yourself:

- **`.claude/skills` (or `agents`) is a symlink** — refused. hai never writes through
  a link it did not create: the files would land wherever the link points, often a
  directory your project tracks in git. Remove the link if you want hai to manage
  that directory, or keep it and manage those skills where they live.
- **A path is a file, not a directory** — refused, with the path and a way out.
- **A file already there that hai did not install** (your own skill sharing a name
  with an incoming one, or a hai file you edited) — you're prompted to overwrite,
  abort, or keep yours. Files you keep stay untracked, so a later `update` won't
  delete them. `--force` overwrites without asking.

A refusal changes nothing: it happens before any clone or write, so `.claude/` is
never left half-installed. `.claude` itself may be a symlink to a directory — only
the install directories underneath it must be real.
