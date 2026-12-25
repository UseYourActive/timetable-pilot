#!/usr/bin/env bash
# Rehearsal of a reached plan limit (manual runs only): once the first commit of this run is on GitHub,
# the model is stopped, so the run ends as if the plan had run out. The orchestrator never starts this.
start=$(git rev-parse HEAD)
url="https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY.git"
while sleep 20; do
  pushed=$(git ls-remote "$url" "refs/heads/$BRANCH" | cut -f1)
  if [ -n "$pushed" ] && [ "$pushed" != "$start" ]; then
    echo "Rehearsal: $pushed is pushed, stopping the model" >> "${REHEARSAL_LOG:-/dev/null}"
    pkill -TERM -x claude || pkill -TERM -f 'claude-code'
    exit 0
  fi
done
