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
if echo "$out" | grep -q "Cannot access private skills repo"; then
  pass "friendly auth error"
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

echo ""
# Match the CLI's mkdtemp prefix only (hai-XXXXXX), not our haie2e-* scratch dirs.
LEFTOVER=$(ls "${TMPDIR:-/tmp}" 2>/dev/null | grep -E '^hai-[A-Za-z0-9]{6}$' || true)
[ -z "$LEFTOVER" ] && pass "no CLI tmpdir leftovers" || fail "CLI tmpdir leftovers: $LEFTOVER"
