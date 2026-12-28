#!/usr/bin/env bash
# Fetches the build plugins (and the formatter that spotless loads when it runs) before the real build (#170).
# Maven Central answers HTTP 429 when many jobs download at once; Maven's own retries wait about three minutes,
# which was not enough when a PR restored a cache without the spotless and PIT plugins. Here every failed try waits
# longer, and `-U` makes the next try ask Central again instead of reading the cached failure.
# The dependency plugin is named with its full coordinates: a bare `dependency:` prefix makes Maven read the
# metadata of every plugin group from Central, and when those reads answer 429 it reports "No plugin found for prefix"
# after twenty minutes instead of a download failure (mutation shard on fd6e5b1).
# MVNW and MAVEN_WAITS (seconds between the tries) exist for tools/ci/ci.test.mjs.
set -u
mvnw="${MVNW:-./mvnw}"
waits="${MAVEN_WAITS:-60 120 240}"
modules='timetable-api,timetable-render,timetable-requests,timetable-app,timetable-export,timetable-auth'
try=1
for wait in $waits 0; do
  if log=$("$mvnw" -B -ntp -U -Pmutation -pl "$modules" org.apache.maven.plugins:maven-dependency-plugin:3.8.1:resolve-plugins spotless:check -q 2>&1); then
    echo "Maven plugins resolved on try $try"
    exit 0
  fi
  # Any other failure (code that is not formatted, say) is for the real build to report, without waiting.
  if ! grep -qE 'Could not (transfer|resolve)|could not be resolved|HTTP Status: 429|No plugin found for prefix' <<<"$log"; then
    echo "Maven plugins resolved on try $try; the build will report: $(grep -m1 ERROR <<<"$log")"
    exit 0
  fi
  grep -m3 ERROR <<<"$log" >&2
  if [ "$wait" = 0 ]; then
    echo "Maven plugins could not be resolved after $try tries" >&2
    exit 1
  fi
  echo "Try $try failed; waiting $wait s before the next" >&2
  sleep "$wait"
  try=$((try + 1))
done
