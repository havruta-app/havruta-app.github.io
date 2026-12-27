#!/usr/bin/env bash
# Publish one source's folder to the "data" branch: replace <name>/ with the files in <dir>.
# Jobs run in parallel, so a push that loses the race fetches again and retries.
URL="https://x-access-token:${GH_TOKEN:?GH_TOKEN is needed}@github.com/${GITHUB_REPOSITORY}.git"
set -euo pipefail
name="$1"; dir="$2"
W="$RUNNER_TEMP/publish-$name"
for attempt in 1 2 3 4 5 6; do
  rm -rf "$W"
  if git ls-remote --exit-code --heads "$URL" data >/dev/null; then
    git clone --quiet --depth 1 --branch data "$URL" "$W"
  else
    mkdir -p "$W" && git -C "$W" init -q -b data && git -C "$W" remote add origin "$URL"
  fi
  rm -rf "$W/$name" && mkdir -p "$W/$name" && cp -r "$dir"/. "$W/$name/"
  cp "$GITHUB_WORKSPACE/tools/data-readme.md" "$W/README.md"
  git -C "$W" config user.name "havruta-data"
  git -C "$W" config user.email "havruta-data@users.noreply.github.com"
  git -C "$W" add -A
  if git -C "$W" diff --cached --quiet; then echo "$name: no changes"; exit 0; fi
  git -C "$W" commit -q -m "[skip ci] Timetable data: $name $(date -u +%F)" # first in the line: Cloudflare Pages then does not try to build a site from data files
  if git -C "$W" push -q origin HEAD:data; then echo "$name: published"; exit 0; fi
  echo "$name: push lost a race, retrying ($attempt)"; sleep $((attempt * 7))
done
exit 1
