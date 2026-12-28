#!/usr/bin/env bash
# Waits until another job of this CI run has uploaded an artifact (#196): the Sonar step of the backend job reads
# the client coverage of the frontend job and the build of the backend-services job.
# Usage: wait-artifact.sh <artifact> <job>. Fails at once when the job ended without the upload, so a failed job
# does not cost the whole step timeout. Needs GH_TOKEN with actions: read, GITHUB_REPOSITORY and GITHUB_RUN_ID.
# GH and WAIT (seconds between looks) exist for tools/ci/ci.test.mjs.
set -u
artifact="$1"
job="$2"
gh="${GH:-gh}"
wait="${WAIT:-5}"
listed() {
  "$gh" api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts?per_page=100" --jq '.artifacts[].name' | grep -qx "$artifact"
}
until listed; do
  # Inside the condition, a failed API call only means: look again.
  if state=$("$gh" api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?per_page=100" --jq ".jobs[] | select(.name == \"$job\") | .conclusion") \
    && [ -n "$state" ] && [ "$state" != "null" ]; then
    # Finished: the upload may still be listed a moment later; one last look decides.
    sleep "$wait"
    listed && break
    echo "::error::The $job job ended ($state) without the $artifact artifact"
    exit 1
  fi
  sleep "$wait"
done
echo "Artifact $artifact of the $job job is uploaded"
