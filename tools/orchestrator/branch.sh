#!/usr/bin/env bash
# Switches to the branch of the run, or creates it. prepare.mjs has already written the notes of this run to .agent/;
# they are set aside, because a copy that somebody committed by mistake would otherwise stop the switch.
set -euo pipefail
url="${REMOTE_URL:-https://x-access-token:${TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
notes=$(mktemp -d)
if [ -d .agent ]; then cp -r .agent/. "$notes/"; fi
if git fetch -q "$url" "$BRANCH" 2>/dev/null; then git checkout -q -f -B "$BRANCH" FETCH_HEAD; else git checkout -q -f -B "$BRANCH"; fi
mkdir -p .agent
cp -r "$notes/." .agent/
