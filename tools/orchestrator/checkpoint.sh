#!/usr/bin/env bash
# Pushes new commits every two minutes, so a run that dies loses almost nothing.
start=$(git rev-parse HEAD)
while sleep 120; do
  [ "$(git rev-parse HEAD)" = "$start" ] ||
    git push -q "https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY.git" "HEAD:refs/heads/$BRANCH"
done
