#!/usr/bin/env bash
# Waits until other jobs of this CI run have uploaded an artifact each (#196): the Sonar step of the backend job
# reads the client coverage of the client-tests jobs and the build of the backend-services job.
# Usage: wait-artifact.sh <artifact> <job> [<artifact> <job>]... Fails at once when a job ended without its upload.
# A job may wait for a runner far longer than it runs (18 min in run 52197712206), so a queued job is waited for,
# with a line in the log once a minute. All artifacts of one call share BUDGET seconds (default 1200, #388), counted
# from the start of the script: when they are over, it fails with the job and its last status. The step that calls it
# has a timeout-minutes above that budget (tested in tools/ci/ci-workflow.test.mjs), so it is never cancelled without a reason.
# The budget is measured on /proc/uptime, which never steps back as the wall clock of a fresh runner can (#411),
# in hundredths of a second: cut to whole seconds, it could end up to a second early (#316).
# Needs GH_TOKEN with actions: read, GITHUB_REPOSITORY and GITHUB_RUN_ID.
# GH, WAIT (seconds between looks) and WAIT_UPTIME (the clock) exist for tools/ci/ci.test.mjs.
set -u
gh="${GH:-gh}"
wait="${WAIT:-5}"
budget="${BUDGET:-1200}"
uptime="${WAIT_UPTIME:-/proc/uptime}"
if [ -r "$uptime" ]; then
  now() { cut -d' ' -f1 "$uptime" | tr -d .; }
else
  now() { date +%s00; }
fi
start=$(now)
began=$(date -u +%Y-%m-%dT%H:%M:%SZ)
# One call that hangs must not outlast the budget unnoticed.
api() { timeout 30 "$gh" api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/$1?per_page=100" --jq "$2"; }
listed() { api artifacts '.artifacts[].name' | grep -qx "$1"; }

wait_for() {
  local artifact="$1" job="$2" answer state conclusion since passed spent minutes reason last='' logged=''
  until listed "$artifact"; do
    # Inside the condition, a failed API call or an answer without a status only means: look again.
    if answer=$(api jobs ".jobs[] | select(.name == \"$job\") | [.status, .conclusion, .started_at] | map(. // \"\") | join(\"|\")") \
      && IFS='|' read -r state conclusion since <<< "$answer" && [ -n "$state" ]; then
      last="$state"
      if [ "$state" = completed ]; then
        # Finished: the upload may still be listed a moment later; one last look decides.
        sleep "$wait"
        listed "$artifact" && break
        echo "::error::The $job job ended (${conclusion:-no conclusion}) without the $artifact artifact"
        exit 1
      fi
    fi
    passed=$(( $(now) - start ))
    spent=$(( passed / 100 ))
    if [ "$passed" -ge $(( budget * 100 )) ]; then
      minutes=$(( spent / 60 ))
      case "$last" in
        queued | waiting | pending | requested) reason='no runner was free (look at the mutation shards of this run)' ;;
        '') last='of unknown status' reason='the jobs API gave no usable answer' ;;
        *) reason="it has not uploaded the $artifact artifact" ;;
      esac
      echo "::error::The $job job is still $last after $minutes minutes; $reason"
      exit 1
    fi
    case "$last" in
      queued | waiting | pending | requested)
        if [ -z "$logged" ] || [ $(( spent - logged )) -ge 60 ]; then
          # GitHub sets started_at of a queued job to the time it was queued.
          echo "$job is still $last (waiting for a runner since ${since:-$began})"
          logged="$spent"
        fi ;;
    esac
    sleep "$wait"
  done
  echo "Artifact $artifact of the $job job is uploaded"
}

while [ $# -ge 2 ]; do
  wait_for "$1" "$2"
  shift 2
done
