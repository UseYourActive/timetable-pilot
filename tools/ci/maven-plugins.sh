#!/usr/bin/env bash
# Fetches the build plugins (and the formatter that spotless loads when it runs) before the real build (#170).
# Maven Central answers HTTP 429 when many jobs download at once; Maven's own retries wait about three minutes,
# which was not enough when a PR restored a cache without the spotless and PIT plugins. Here every failed try waits
# longer, and `-U` makes the next try ask Central again instead of reading the cached failure.
# The dependency plugin is named with its full coordinates: a bare `dependency:` prefix makes Maven read the
# metadata of every plugin group from Central, and when those reads answer 429 it reports "No plugin found for prefix"
# after twenty minutes instead of a download failure (mutation shard on fd6e5b1).
# `resolve-plugins` leaves out the dependencies that a plugin declares in the pom, so the JUnit 5 provider of PIT
# (pitest-junit5-plugin) was fetched by the real build, outside these waits, and one shard of #423 failed on 429 for
# its pom; `get` fetches it here, with the version read from the root pom.
# It also fetches what the build of the Quarkus modules resolves only while it runs (#418): `go-offline` of the Quarkus
# plugin gets every dependency with the `*-deployment` artifacts, which neither `resolve-plugins` nor
# `dependency:go-offline` sees, and `get@fetch-error-prone` and `get@fetch-nullaway` (executions in the root pom) get
# the annotation processors of the compiler. In the e2e matrix of PR #357 (runs 52240522655 and 52242186870) this
# script passed and the build then failed on 429 for quarkus-rest-client-jackson-deployment, because the cache was
# saved by a job that does not build export or auth. Now every saved cache builds all modules offline.
# Surefire picks its JUnit provider (surefire-junit-platform) only while it runs tests, so `resolve-plugins` leaves it
# out too, and a cache saved by a job that runs no test lacks it: on run 52306556715 the backend job passed this script
# and then failed on 429 for the provider (#602). It is fetched here with its run-time dependencies, in the version of
# Surefire in the root pom. That takes a Maven call of its own: with two `get` goals and two `-Dartifact` options in one
# call the last option wins for both, and Maven still reports success.
# One try is both calls under one `timeout`: first the provider, so that unformatted code, which ends the second call,
# cannot keep it from being fetched, then everything else. A failure of either is a failed try.
# `./mvnw` first downloads Maven itself when the machine lacks it, and writes other words than Maven when that fails:
# `Error: <reason>` and `Failed to install the Maven distribution`, after `Warning: <reason>, retrying in <n>s` for a
# fault that can pass (429, 5xx, a lost connection). Such a try is a failed download too (#635): on run 52321560554 this
# script took it for a failure of the build and the next step failed on the same 429. A 404 or a wrong checksum is left
# to the build, also when a passing fault came before it, since waiting does not repair them.
# All tries and waits together stay within MAVEN_BUDGET seconds (default 1200, #292): each try is ended by `timeout`
# after MAVEN_TRY seconds or when the budget runs out, and a wait that would end after it is not started. Every job of ci.yml that runs this
# script has a timeout-minutes of at least budget / 60 + 10 (tested in tools/ci/ci.test.mjs), so a long 429 period
# fails this step with a reason instead of getting the job cancelled.
# The budget is measured on a monotonic clock, like `timeout` and `sleep` measure theirs: the first field of
# /proc/uptime, which never steps back. The wall clock of a fresh runner can step back while it syncs its time; on run
# 52235275783 and 52250229034 it lost about 0.7-0.9 s during a try, so the script started a try the budget did not
# allow (#411, #439). Where /proc/uptime cannot be read (not Linux), `date +%s%3N` is the fallback.
# This script is part of the Maven cache key (`cache-dependency-path` of setup-java in ci.yml, #304): changing it,
# say to fetch another plugin or version, gives a new key, so the first job on main saves a new cache that went
# through it. Without that, main kept an entry saved before the script existed and every PR fetched its plugins.
# A download that goes silent must not use up the budget (#846): on run 52536117155 one did, so there was no second try
# and the log did not name the file. Two limits prevent that:
# - 60 s without any data, `aether.transport.http.requestTimeout` in .mvn/maven.config, for every Maven call. Maven's
#   default is 30 minutes, longer than the budget. It limits the silence, not the length of a download, so a slow file
#   still arrives; Maven then names the file with "Could not transfer artifact ... Read timed out".
# - 480 s for one try (MAVEN_TRY), for what the first limit does not see: the wrapper that downloads Maven itself, or
#   several slow files in a row. It is more than the six to seven minutes that Maven's own retries take on HTTP 429, and
#   two full tries with the first wait (2 x 480 + 60 = 1020 s) still fit into the budget.
# MVNW, MAVEN_WAITS (seconds between the tries), MAVEN_TRY and MAVEN_UPTIME (the file read instead of /proc/uptime) can
# be set for tools/ci/ci.test.mjs.
set -u
mvnw="${MVNW:-./mvnw}"
waits="${MAVEN_WAITS:-60 120 240}"
budget="${MAVEN_BUDGET:-1200}"
pom="$(dirname "$0")/../../pom.xml"
junit5=$(sed -n 's:.*<pitest-junit5.version>\(.*\)</pitest-junit5.version>.*:\1:p' "$pom")
surefire=$(sed -n 's:.*<surefire-plugin.version>\(.*\)</surefire-plugin.version>.*:\1:p' "$pom")
quarkus=$(sed -n 's:.*<quarkus.platform.version>\(.*\)</quarkus.platform.version>.*:\1:p' "$pom")
dependency='org.apache.maven.plugins:maven-dependency-plugin:3.8.1'
modules='timetable-api,timetable-render,timetable-requests,timetable-app,timetable-export,timetable-auth'
provider=("$mvnw" -B -ntp -U -N "$dependency:get"
  -Dartifact="org.apache.maven.surefire:surefire-junit-platform:$surefire" -q)
plugins=("$mvnw" -B -ntp -U -Pmutation -pl "$modules" "$dependency:resolve-plugins"
  "$dependency:get" -Dartifact="org.pitest:pitest-junit5-plugin:$junit5"
  "$dependency:get@fetch-error-prone" "$dependency:get@fetch-nullaway"
  "io.quarkus.platform:quarkus-maven-plugin:$quarkus:go-offline"
  spotless:check -q)
# Runs the first $1 arguments after it as one command and, when that succeeds, the rest as a second one.
# shellcheck disable=SC2016 # expanded by the inner bash
both='n=$1; shift; "${@:1:n}" && "${@:n+1}"'
ms() { awk -v s="$1" 'BEGIN { printf "%d", s * 1000 }'; }
uptime="${MAVEN_UPTIME:-/proc/uptime}"
if [ -r "$uptime" ]; then
  now() { awk '{ printf "%.0f", $1 * 1000 }' "$uptime"; }
else
  now() { date +%s%3N; }
fi
start=$(now)
budget_ms=$(ms "$budget")
try_ms=$(ms "${MAVEN_TRY:-480}")
spent() { echo $(( $(now) - start )); }
out_of_budget() {
  echo "Maven plugins could not be resolved within $budget s ($1 tries)" >&2
  echo "Maven Central kept failing (see tools/ci/maven-plugins.sh and docs/lessons.md); the change itself was not built" >&2
  exit 1
}
# The wrapper could not download Maven itself, and its last error is one that can pass.
wrapper_download_failed() {
  grep -q '^Failed to install the Maven distribution' <<<"$log" && grep -qE 'retrying in [0-9]+s$' <<<"$log" \
    && ! grep -E '^Error: ' <<<"$log" | grep -vE 'HTTP 429( |$)' | grep -qE 'HTTP 4[0-9][0-9]( |$)|Failed to validate'
}
# The first $1 lines with a reason: `[ERROR]` of Maven, `Error:` of the wrapper.
reasons() { grep -m"$1" -E 'ERROR|^Error: ' <<<"$log"; }
try=1
for wait in $waits 0; do
  left=$(( budget_ms - $(spent) ))
  [ "$left" -gt 0 ] || out_of_budget $((try - 1))
  by_budget=1
  [ "$left" -le "$try_ms" ] || { left=$try_ms; by_budget=0; }
  limit=$(awk -v m="$left" 'BEGIN { printf "%.3f", m / 1000 }')
  log=$(timeout -k 5 "$limit" bash -c "$both" try "${#provider[@]}" "${provider[@]}" "${plugins[@]}" 2>&1)
  status=$?
  if [ "$status" = 0 ]; then
    echo "Maven plugins resolved on try $try"
    exit 0
  fi
  # A try that timeout ended (124, or 137 after the kill) waited for Central like a failed download.
  if [ "$status" = 124 ] || [ "$status" = 137 ]; then
    log="$log
[ERROR] Try $try ended after $limit s by timeout: Could not resolve the plugins in time"
  fi
  # Any other failure (code that is not formatted, say) is for the real build to report, without waiting.
  if ! grep -qE 'Could not (transfer|resolve)|could not be resolved|HTTP Status: 429|No plugin found for prefix' <<<"$log" \
    && ! wrapper_download_failed; then
    echo "Maven plugins resolved on try $try; the build will report: $(reasons 1)"
    exit 0
  fi
  reasons 3 >&2
  # A try that the budget ended used it up, however late the clock is read afterwards.
  if [ "$by_budget" = 1 ] && { [ "$status" = 124 ] || [ "$status" = 137 ]; }; then out_of_budget "$try"; fi
  if [ "$wait" = 0 ]; then
    echo "Maven plugins could not be resolved after $try tries" >&2
    exit 1
  fi
  # The wait must leave time for another try, or it only uses up the budget.
  [ $(( $(spent) + $(ms "$wait") )) -lt "$budget_ms" ] || out_of_budget "$try"
  echo "Try $try failed; waiting $wait s before the next" >&2
  sleep "$wait"
  try=$((try + 1))
done
