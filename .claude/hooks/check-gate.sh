#!/usr/bin/env bash
# Quality gate for app code.
#   init   (SessionStart): remember the app files as they are now, if nothing is remembered yet
#   record (npm run verify, after all checks pass): add the app files' state to the verified list (last 20)
#   stop   (Stop hook, default): block finishing if app files changed since the last verified state
cd "$(git rev-parse --show-toplevel 2>/dev/null || echo .)" || exit 0
STAMP=.claude/.verified-hash
hash() {
  git ls-files -co --exclude-standard -- src tests index.html vite.config.ts package.json tsconfig.json extension 2>/dev/null \
    | sort | xargs -r sha1sum 2>/dev/null | sha1sum | cut -c1-40
}
case "${1:-stop}" in
  init)   [ -f "$STAMP" ] || hash > "$STAMP" ;;
  record) { hash; tail -n 19 "$STAMP" 2>/dev/null; } > "$STAMP.tmp" && mv "$STAMP.tmp" "$STAMP"; echo "checks passed: state recorded" ;;
  stop)
    input=$(cat)
    # don't loop: if this stop already came from a block, let it go
    echo "$input" | grep -q '"stop_hook_active": *true' && exit 0
    [ -f "$STAMP" ] || { hash > "$STAMP"; exit 0; }
    grep -qx "$(hash)" "$STAMP" && exit 0  # any recently verified state is fine
    printf '%s\n' '{"decision":"block","reason":"App code changed since the last full check. Run `npm run verify` (test, check:i18n, check:rtl, build, check:bundle) and fix any failure before finishing. If this change was not meant to be kept, revert it instead."}'
    ;;
esac
exit 0
