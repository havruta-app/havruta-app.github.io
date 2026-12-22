#!/usr/bin/env bash
# All five checks. The ones that don't depend on each other run side by side; the bundle check waits for the build.
cd "$(git rev-parse --show-toplevel)" || exit 1
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
names=(test check:i18n check:rtl build); pids=()
for n in "${names[@]}"; do npm run -s "$n" > "$out/${n/:/-}" 2>&1 & pids+=($!); done
fail=0
for i in "${!names[@]}"; do
  if wait "${pids[$i]}"; then tail -n 6 "$out/${names[$i]/:/-}"; else fail=1; echo "FAILED: ${names[$i]}"; cat "$out/${names[$i]/:/-}"; fi
done
[ $fail = 0 ] || exit 1
npm run -s check:bundle || exit 1
bash .claude/hooks/check-gate.sh record
