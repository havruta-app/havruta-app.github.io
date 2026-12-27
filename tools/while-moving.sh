#!/usr/bin/env bash
# Run a collector for as long as it makes progress: stop it when no new file appeared in <dir> for <minutes>.
# Usage: while-moving.sh <dir> <minutes> <command...>
set -uo pipefail
dir="$1"; quiet="$2"; shift 2
"$@" & pid=$!
trap 'kill "$pid" 2>/dev/null' EXIT TERM INT
last=$(date +%s)
while kill -0 "$pid" 2>/dev/null; do
  sleep "${WATCH_EVERY:-15}"
  # Newest file under the folder, in seconds since 1970.
  new=$(find "$dir" -type f -printf '%T@\n' 2>/dev/null | sort -n | tail -1 | cut -d. -f1)
  [ -n "$new" ] && [ "$new" -gt "$last" ] && last="$new"
  if [ $(( $(date +%s) - last )) -ge $(( quiet * 60 )) ]; then
    echo "::warning::no new page for $quiet minutes; stopped"; exit 1
  fi
done
trap - EXIT; wait "$pid"
