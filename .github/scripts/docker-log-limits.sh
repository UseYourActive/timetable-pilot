#!/usr/bin/env bash
# Whether Docker's own log files are limited (#474): the driver, the options of every container of the installed
# application, and the files that a container writing 50 MB leaves behind. Run as root: the files belong to root.
#   .github/scripts/docker-log-limits.sh <image with sh, head, tr and fold> [Compose project]
set -euo pipefail
image="${1:?an image with a shell}"
project="${2:-timetable}"

driver="$(docker info --format '{{.LoggingDriver}}')"
echo "driver: $driver"
[[ "$driver" = json-file ]]

containers="$(docker ps -aq --filter "label=com.docker.compose.project=$project")"
[[ -n "$containers" ]] || { echo "no container of $project"; exit 1; }
for c in $containers; do
  options="$(docker inspect --format '{{json .HostConfig.LogConfig}}' "$c")"
  echo "$(docker inspect --format '{{.Name}}' "$c") $options"
  jq -e '.Type == "json-file" and .Config["max-size"] == "10m" and .Config["max-file"] == "3"' <<<"$options" >/dev/null ||
    { echo "without the limits"; exit 1; }
done

# 500,000 lines of 100 characters.
chatty="$(docker run -d --network none --entrypoint sh "$image" -c 'head -c 50000000 /dev/zero | tr "\0" "x" | fold -w 100')"
trap 'docker rm -f "$chatty" >/dev/null' EXIT
[[ "$(timeout 300 docker wait "$chatty")" = 0 ]]
log="$(docker inspect --format '{{.LogPath}}' "$chatty")"
ls -l "$(dirname "$log")"
files=("$log"*)
size="$(cat "${files[@]}" | wc -c)"
line="$(head -n 2 "$log" | tail -n 1 | wc -c)"
echo "${#files[@]} files, $size bytes; one line has $line"
# Exactly 3: fewer would mean that nothing was rotated.
[[ "${#files[@]}" = 3 ]]
[[ "$size" -le $(( 30000000 + line )) ]]
