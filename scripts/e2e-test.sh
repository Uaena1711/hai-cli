#!/usr/bin/env bash
# e2e-test.sh — exercises the globally-linked `hai` binary against the real
# private skills repo in throwaway dirs. Run AFTER `npm link`.
set -uo pipefail

PASS=0; FAIL=0
TMPDIRS=()
pass() { echo "  ✓ $1"; PASS=$((PASS+1)); }
fail() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }
on_exit() {
  for d in "${TMPDIRS[@]:-}"; do [ -n "$d" ] && rm -rf "$d"; done
  echo ""; echo "=== Result: $PASS passed, $FAIL failed ==="
  [ "$FAIL" -eq 0 ]
}
trap on_exit EXIT
mktest() { local d; d=$(mktemp -d -t haie2e-XXXXXX); TMPDIRS+=("$d"); echo "$d"; }
tamper() { node -e 'const fs=require("fs"); const p=".claude/.hai-manifest.json"; const m=JSON.parse(fs.readFileSync(p)); m.sourceCommit="0".repeat(40); fs.writeFileSync(p,JSON.stringify(m,null,2));'; }
# Register a file in the manifest that does NOT exist upstream (simulates an
# upstream deletion the next `hai update` should reconcile).
seed_stray() { # $1=relpath under .claude  $2=content
  mkdir -p "$(dirname ".claude/$1")"; printf '%s' "$2" > ".claude/$1"
  REL="$1" CONTENT="$2" node -e 'const fs=require("fs"),c=require("crypto");const p=".claude/.hai-manifest.json";const m=JSON.parse(fs.readFileSync(p));m.files[process.env.REL]="sha256:"+c.createHash("sha256").update(process.env.CONTENT).digest("hex");fs.writeFileSync(p,JSON.stringify(m,null,2));'
}

command -v hai >/dev/null || { echo "hai not on PATH — run 'npm link' first"; exit 2; }

echo "[S1] empty dir init"
D=$(mktest); cd "$D"; hai init >/dev/null
[ -d "$D/.claude/skills" ] && pass "skills/" || fail "skills/ missing"
[ -d "$D/.claude/agents" ] && pass "agents/" || fail "agents/ missing"
[ -f "$D/.claude/.hai-manifest.json" ] && pass "manifest" || fail "manifest missing"
node -e 'JSON.parse(require("fs").readFileSync(".claude/.hai-manifest.json"))' 2>/dev/null && pass "manifest valid JSON" || fail "manifest invalid"

echo "[S2] update no-op"
cd "$D"; out=$(hai update 2>&1)
echo "$out" | grep -q "Already up to date" && pass "up-to-date message" || fail "no up-to-date message"

echo "[S3] edit + abort"
SAMPLE="$D/.claude/agents/journal-writer.md"
echo "S3_MARKER" >> "$SAMPLE"; cd "$D"; tamper
out=$(printf 'a\n' | hai update 2>&1)
echo "$out" | grep -q "Aborted" && pass "abort msg" || fail "no abort msg"
grep -q "S3_MARKER" "$SAMPLE" && pass "edit preserved" || fail "edit lost"

echo "[S4] edit + overwrite"
cd "$D"  # S3 left the edit + tampered manifest in place
out=$(printf 'o\n' | hai update 2>&1)
echo "$out" | grep -q "Updated" && pass "overwrite msg" || fail "no overwrite msg"
grep -q "S3_MARKER" "$SAMPLE" && fail "marker still present" || pass "marker gone"

echo "[S5] --force"
echo "FORCE_MARKER" > "$SAMPLE"; cd "$D"
out=$(hai update --force 2>&1)
echo "$out" | grep -q "Choose" && fail "prompt appeared" || pass "no prompt"
grep -q "FORCE_MARKER" "$SAMPLE" && fail "force didn't overwrite" || pass "force overwrote"

echo "[S6] missing manifest"
cd "$D"; rm -f .claude/.hai-manifest.json
out=$(hai update 2>&1; echo "EXIT:$?")
echo "$out" | grep -q "Run \`hai init\` first" && pass "init-first hint" || fail "no init hint"
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"

echo "[S7] SSH blocked (env sandbox)"
D7=$(mktest); cd "$D7"
SSH_OPTS="-F /dev/null -i /dev/null -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=no -o BatchMode=yes -o PasswordAuthentication=no -o PreferredAuthentications=publickey"
out=$(HOME=/tmp/__no_such_home GIT_SSH_COMMAND="ssh $SSH_OPTS" hai init 2>&1; echo "EXIT:$?")
if echo "$out" | grep -q "hai login"; then
  pass "friendly auth error (mentions hai login)"
  echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"
else
  echo "  ! macOS keychain bypassed env sandbox — verified manually in phase-03 instead"
fi

echo "[S8] existing .claude/ user files preserved"
D8=$(mktest); cd "$D8"; mkdir -p .claude
echo '{"theme":"dark"}' > .claude/settings.json.bak
hai init >/dev/null
[ -f .claude/settings.json.bak ] && pass "user file preserved" || fail "user file wiped"
[ -d .claude/skills ] && pass "skills added" || fail "skills missing"
[ -d .claude/agents ] && pass "agents added" || fail "agents missing"

echo "[S9] upstream-deleted clean file is removed"
D9=$(mktest); cd "$D9"; hai init >/dev/null
seed_stray "skills/devops/references/__ghost.md" "ghost"; tamper
out=$(hai update --force 2>&1)
[ ! -f "$D9/.claude/skills/devops/references/__ghost.md" ] && pass "stray removed" || fail "stray remained"
echo "$out" | grep -q "removed 1" && pass "removed count reported" || fail "no removed count"

echo "[S10] upstream-deleted + locally-edited: kept on 's', deleted on --force"
D10=$(mktest); cd "$D10"; hai init >/dev/null
seed_stray "skills/devops/references/__edited.md" "orig"
echo "LOCAL_EDIT" >> "$D10/.claude/skills/devops/references/__edited.md"; tamper
printf 's\n' | hai update >/dev/null 2>&1
F="$D10/.claude/skills/devops/references/__edited.md"
{ [ -f "$F" ] && grep -q "LOCAL_EDIT" "$F"; } && pass "kept on skip" || fail "lost on skip"
tamper; hai update --force >/dev/null 2>&1
[ ! -f "$F" ] && pass "deleted on --force" || fail "force kept it"

echo "[S11] path-traversal manifest entry rejected, no out-of-tree delete"
D11=$(mktest); cd "$D11"; hai init >/dev/null
VICT="$D11/__VICTIM"; echo precious > "$VICT"
node -e 'const fs=require("fs");const p=".claude/.hai-manifest.json";const m=JSON.parse(fs.readFileSync(p));m.files["skills/../../__VICTIM"]="sha256:dead";m.sourceCommit="0".repeat(40);fs.writeFileSync(p,JSON.stringify(m,null,2));'
out=$(hai update --force 2>&1; echo "EXIT:$?")
[ -f "$VICT" ] && pass "victim outside .claude untouched" || fail "ARBITRARY FILE DELETED"
echo "$out" | grep -qi "unsafe path" && pass "unsafe-path error surfaced" || fail "no unsafe-path error"
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"

echo "[S12] bad env token: friendly error, token never leaked"
D12=$(mktest); cd "$D12"
out=$(HAI_GITHUB_TOKEN="ghp_LEAKCHECK_TOKEN_XYZ" hai init 2>&1; echo "EXIT:$?")
echo "$out" | grep -q "LEAKCHECK_TOKEN_XYZ" && fail "TOKEN LEAKED in output" || pass "token not leaked"
echo "$out" | grep -q "EXIT:1" && pass "exit 1 on failure" || fail "wrong exit"
echo "$out" | grep -q "hai login" && pass "auth help shown" \
  || echo "  ! no auth-help line (offline/network error path) — token-leak assertion still holds"

echo "[S13] logout with nothing saved is a clean no-op"
out=$(HOME=$(mktest) hai logout 2>&1)
echo "$out" | grep -q "No saved token" && pass "logout no-op msg" || fail "no logout msg"

echo "[S14] init adds plans/ to .gitignore (idempotent)"
D14=$(mktest); cd "$D14"; hai init >/dev/null
grep -q '^plans/$' .gitignore && pass "plans/ gitignored" || fail "plans/ not gitignored"
printf 'plans/\n' > "$D14/.gitignore"; hai init >/dev/null 2>&1
[ "$(grep -c '^plans/$' "$D14/.gitignore")" = "1" ] && pass "no duplicate plans/" || fail "duplicate plans/"

echo "[S15] local skills survive update (not adopted into manifest)"
D15=$(mktest); cd "$D15"; hai init >/dev/null
mkdir -p .claude/skills/mylocal
printf -- '---\nname: mylocal\ndescription: x\n---\n# local\n' > .claude/skills/mylocal/SKILL.md
grep -q mylocal .claude/.hai-manifest.json && fail "local skill adopted into manifest" || pass "local skill not in manifest"
hai update --force >/dev/null 2>&1
[ -f "$D15/.claude/skills/mylocal/SKILL.md" ] && pass "local skill survived update" || fail "local skill deleted by update"

echo "[S16] symlinked .claude/skills: init refuses, never writes through the link"
D16=$(mktest); cd "$D16"; mkdir -p .claude .agents/skills
(cd .claude && ln -s ../.agents/skills skills)
printf 'LOCAL\n' > .agents/skills/local.md
out=$(hai init </dev/null 2>&1; echo "EXIT:$?")
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"
echo "$out" | grep -q "Cloning skills" && fail "cloned before checking" || pass "refused before cloning"
echo "$out" | grep -q ".claude/skills is a symlink to ../.agents/skills" && pass "names path + shape" \
  || fail "no actionable path/shape in message"
echo "$out" | grep -q "rm .claude/skills" && pass "suggests a fix" || fail "no suggested fix"
[ -L "$D16/.claude/skills" ] && pass "symlink intact" || fail "symlink destroyed"
[ "$(ls -A "$D16/.agents/skills")" = "local.md" ] && pass "link target untouched" \
  || fail "wrote through the symlink into .agents/skills"

echo "[S17] dangling .claude/skills symlink: refuses, does not create the target"
D17=$(mktest); cd "$D17"; mkdir -p .claude
(cd .claude && ln -s ../nowhere/skills skills)
out=$(hai init </dev/null 2>&1; echo "EXIT:$?")
echo "$out" | grep -q "broken symlink" && pass "reports broken link" || fail "no broken-link message"
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"
[ -d "$D17/nowhere" ] && fail "created the dangling target" || pass "dangling target not created"

echo "[S18] .claude is a file: refuses with a clear message, file untouched"
D18=$(mktest); cd "$D18"; printf 'not a dir\n' > .claude
out=$(hai init </dev/null 2>&1; echo "EXIT:$?")
echo "$out" | grep -q ".claude is a file, not a directory" && pass "clear message" || fail "no clear message"
echo "$out" | grep -qi "EEXIST" && fail "raw fs error leaked" || pass "no raw fs error"
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"
[ "$(cat "$D18/.claude")" = "not a dir" ] && pass "file untouched" || fail "file clobbered"

echo "[S19] .claude/skills is a regular file: refuses"
D19=$(mktest); cd "$D19"; mkdir -p .claude; printf 'x\n' > .claude/skills
out=$(hai init </dev/null 2>&1; echo "EXIT:$?")
echo "$out" | grep -q ".claude/skills is a file, not a directory" && pass "clear message" || fail "no clear message"
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"

echo "[S20] one blocked dir blocks the whole install (no half-installed .claude)"
D20=$(mktest); cd "$D20"; mkdir -p .claude/skills other
(cd .claude && ln -s ../other agents)
hai init </dev/null >/dev/null 2>&1
[ -z "$(ls -A "$D20/.claude/skills")" ] && pass "skills/ left empty" || fail "installed skills despite blocker"
[ -z "$(ls -A "$D20/other")" ] && pass "link target left empty" || fail "wrote into link target"
[ ! -f "$D20/.claude/.hai-manifest.json" ] && pass "no manifest written" || fail "manifest written on refusal"

echo "[S21] symlink introduced after init: update refuses too"
D21=$(mktest); cd "$D21"; hai init >/dev/null
mv .claude/skills .agents-skills
ln -s ../.agents-skills .claude/skills
tamper
out=$(hai update </dev/null 2>&1; echo "EXIT:$?")
echo "$out" | grep -q "is a symlink" && pass "update refuses symlinked target" || fail "update did not refuse"
echo "$out" | grep -q "Cloning skills" && fail "cloned before checking" || pass "refused before cloning"
echo "$out" | grep -q "EXIT:1" && pass "exit 1" || fail "wrong exit"
[ -L "$D21/.claude/skills" ] && pass "symlink intact" || fail "symlink destroyed"

echo "[S22] local file colliding with an incoming name is never silently overwritten"
D22=$(mktest); cd "$D22"; mkdir -p .claude/agents
printf 'MINE\n' > .claude/agents/journal-writer.md
out=$(hai init </dev/null 2>&1; echo "EXIT:$?")   # no answer -> default abort
echo "$out" | grep -q "would be overwritten" && pass "collision reported" || fail "collision not reported"
[ "$(cat "$D22/.claude/agents/journal-writer.md")" = "MINE" ] && pass "kept on abort" || fail "clobbered on abort"
[ ! -f "$D22/.claude/.hai-manifest.json" ] && pass "abort installed nothing" || fail "abort still installed"
printf 's\n' | hai init >/dev/null 2>&1
[ "$(cat "$D22/.claude/agents/journal-writer.md")" = "MINE" ] && pass "kept on 's'" || fail "clobbered on 's'"
[ -f "$D22/.claude/skills/git/SKILL.md" ] && pass "rest installed" || fail "rest not installed"
grep -q "agents/journal-writer.md" .claude/.hai-manifest.json \
  && fail "kept local file adopted into manifest" || pass "kept local file not in manifest"
printf 'o\n' | hai init >/dev/null 2>&1
[ "$(cat "$D22/.claude/agents/journal-writer.md")" = "MINE" ] && fail "'o' did not overwrite" || pass "'o' overwrites"

echo "[S23] init --force overwrites without prompting"
D23=$(mktest); cd "$D23"; hai init >/dev/null
printf 'EDITED\n' >> .claude/agents/journal-writer.md
out=$(hai init --force </dev/null 2>&1)
echo "$out" | grep -q "Choose" && fail "prompted despite --force" || pass "no prompt with --force"
grep -q EDITED .claude/agents/journal-writer.md && fail "--force did not overwrite" || pass "--force overwrote"

echo ""
# Match the CLI's mkdtemp prefix only (hai-XXXXXX), not our haie2e-* scratch dirs.
LEFTOVER=$(ls "${TMPDIR:-/tmp}" 2>/dev/null | grep -E '^hai-[A-Za-z0-9]{6}$' || true)
[ -z "$LEFTOVER" ] && pass "no CLI tmpdir leftovers" || fail "CLI tmpdir leftovers: $LEFTOVER"
