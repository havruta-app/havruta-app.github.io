#!/usr/bin/env bash
# Start the local test relay in the background (ws://localhost:${RELAY_PORT:-7777}). The ws package goes to a cache dir, not the app.
set -e
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/havruta-relay"
[ -d "$CACHE/node_modules/ws" ] || npm i -s --prefix "$CACHE" ws@8 >/dev/null
cd "$(dirname "$0")"
NODE_PATH="$CACHE/node_modules" nohup node relay.cjs > "$CACHE/relay.log" 2>&1 &
sleep 1; echo "relay on ws://localhost:${RELAY_PORT:-7777} (log: $CACHE/relay.log)"
