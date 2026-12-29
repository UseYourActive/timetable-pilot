#!/usr/bin/env bash
# Runs CI work in the background across steps of one job, without hiding its failure (#280).
#   tools/ci/background.sh start NAME COMMAND [ARGS...]   starts COMMAND, keeps its output and exit status
#   tools/ci/background.sh wait NAME [NAME...]             waits for each, prints its log, fails when one failed
#   tools/ci/background.sh until NAME TEXT [TEXT...]       waits until the log of NAME holds every TEXT, or NAME ended
# `until` lets later steps use what NAME has finished while it goes on (#432): the stack starts once Maven has
# packaged the services, next to the black-box tests. It fails when NAME failed; when NAME ended well without a
# TEXT, all its work is done, so it goes on. `wait` is still needed after it, for the exit status.
# The output goes to $BACKGROUND_DIR/NAME.log (default $RUNNER_TEMP/background), the exit status to NAME.status.
# A process started in one step keeps running in the next ones; `wait` reads the status file, because the
# process is no child of the later step's shell. `wait` gives up after BACKGROUND_TIMEOUT seconds (default 900),
# below the job's timeout, and then fails with the log so far. A name that was never started fails as well.
set -u
dir="${BACKGROUND_DIR:-${RUNNER_TEMP:-/tmp}/background}"
limit="${BACKGROUND_TIMEOUT:-900}"
mkdir -p "$dir"

case "${1:-}" in
  start)
    [ $# -ge 3 ] || { echo "usage: $0 start NAME COMMAND [ARGS...]" >&2; exit 2; }
    name="$2"; shift 2
    rm -f "$dir/$name.status"
    : > "$dir/$name.log"
    # setsid + nohup: the job's later steps do not end it; the status file is written last, after the command.
    setsid nohup bash -c '"$@" >> "$0.log" 2>&1; echo $? > "$0.status.tmp"; mv "$0.status.tmp" "$0.status"' \
      "$dir/$name" "$@" < /dev/null > /dev/null 2>&1 &
    echo "started $name in the background: $*"
    ;;
  wait)
    [ $# -ge 2 ] || { echo "usage: $0 wait NAME [NAME...]" >&2; exit 2; }
    shift
    failed=()
    deadline=$(( $(awk '{ printf "%d", $1 }' /proc/uptime) + limit ))
    for name in "$@"; do
      if [ ! -e "$dir/$name.log" ]; then
        echo "::error::$name was never started in the background"
        failed+=("$name"); continue
      fi
      while [ ! -e "$dir/$name.status" ] && [ "$(awk '{ printf "%d", $1 }' /proc/uptime)" -lt "$deadline" ]; do
        sleep 1
      done
      status=$(cat "$dir/$name.status" 2>/dev/null || echo "timeout")
      echo "::group::$name (exit status $status)"
      cat "$dir/$name.log"
      echo "::endgroup::"
      if [ "$status" != "0" ]; then
        # The log again, outside the group, so the reason is seen without opening anything.
        echo "::error::$name failed in the background (exit status $status after at most $limit s); its log:"
        cat "$dir/$name.log"
        failed+=("$name")
      fi
    done
    if [ ${#failed[@]} -gt 0 ]; then
      echo "failed in the background: ${failed[*]}" >&2
      exit 1
    fi
    ;;
  until)
    [ $# -ge 3 ] || { echo "usage: $0 until NAME TEXT [TEXT...]" >&2; exit 2; }
    name="$2"; shift 2
    [ -e "$dir/$name.log" ] || { echo "::error::$name was never started in the background"; exit 1; }
    deadline=$(( $(awk '{ printf "%d", $1 }' /proc/uptime) + limit ))
    for text in "$@"; do
      until [ -e "$dir/$name.status" ] || grep -qF -- "$text" "$dir/$name.log"; do
        if [ "$(awk '{ printf "%d", $1 }' /proc/uptime)" -ge "$deadline" ]; then
          echo "::error::$name did not reach '$text' within $limit s; its log:"
          cat "$dir/$name.log"
          exit 1
        fi
        sleep 1
      done
    done
    status=$(cat "$dir/$name.status" 2>/dev/null || echo 0)
    if [ "$status" != "0" ]; then
      echo "::error::$name failed in the background (exit status $status); its log:"
      cat "$dir/$name.log"
      exit 1
    fi
    echo "$name has reached: $*"
    ;;
  *)
    echo "usage: $0 start NAME COMMAND [ARGS...] | wait NAME [NAME...] | until NAME TEXT [TEXT...]" >&2
    exit 2
    ;;
esac
