#!/usr/bin/env bash
# Pushes HEAD to the branch of the run. checkpoint.sh and the last step of agent.yml both push; at the same moment GitHub
# refuses one of them ("cannot lock ref") and the run ended red (#821). So one waits for the other, and then finds its
# commits already there. A refusal for another reason is tried again, never with force.
set -uo pipefail
url="${REMOTE_URL:-https://x-access-token:${TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
lock="$(git rev-parse --absolute-git-dir)/agent-push.lock"
for try in 1 2 3; do
  # -o: a child of a push that was stopped does not keep the lock
  flock -o "$lock" timeout 60 git push -q "$url" "HEAD:refs/heads/$BRANCH" && exit 0
  [ "$try" = 3 ] || sleep "${PUSH_PAUSE:-5}"
done
exit 1
