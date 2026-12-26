#!/usr/bin/env bash
# Pushes new commits every two minutes, so a run that dies loses almost nothing.
# A push cancels the checks of the commit before it. While a repair can still learn from them (checks-watch.mjs),
# pushing waits, but at most 15 minutes.
start=$(git rev-parse HEAD)
while sleep 120; do
  if [ -f .agent/checks-running ] && [ "$SECONDS" -lt 900 ]; then continue; fi
  [ "$(git rev-parse HEAD)" = "$start" ] ||
    git push -q "https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY.git" "HEAD:refs/heads/$BRANCH"
done
