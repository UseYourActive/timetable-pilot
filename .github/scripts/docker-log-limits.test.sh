#!/usr/bin/env bash
# Tests limit_docker_logs of deploy/lib.sh (#474) on files in a temporary directory; needs jq, but no Docker and no root.
#   .github/scripts/docker-log-limits.test.sh
set -uo pipefail
lib="$(dirname "$(readlink -f "$0")")/../../deploy/lib.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
config="$work/docker/daemon.json"
failed=0
limits='"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "3"}'

# A stand-in that notes its calls; `restart` fails while the configuration contains "refused".
mkdir "$work/bin"
cat > "$work/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$CALLS"
[ "$1" != restart ] || ! grep -qs refused "$TIMETABLE_DOCKER_CONFIG_FILE"
EOF
chmod +x "$work/bin/systemctl"

run() {
  : > "$work/calls"
  PATH="$work/bin:$PATH" CALLS="$work/calls" TIMETABLE_DOCKER_CONFIG_FILE="$config" \
    bash -c '. "$1"; limit_docker_logs' _ "$lib" 2> "$work/errors"
}
restarts() { grep -c '^restart docker$' "$work/calls"; }
check() {
  local what="$1"; shift
  if "$@"; then echo "ok: $what"; else echo "FAILED: $what"; cat "$work/errors"; failed=1; fi
}
same_json() { jq -e --argjson want "$1" '. == $want' "$config" >/dev/null; }
no_leftovers() { [[ "$(ls -A "$work/docker")" = daemon.json ]]; }
# given [content]: the configuration before the run; without content there is no file and no directory.
given() { rm -rf "$work/docker"; if [[ $# -gt 0 ]]; then mkdir "$work/docker"; printf '%s' "$1" > "$config"; fi; }

# merges <name> <expected JSON>, then a second run that changes nothing
merges() {
  run; check "$1: succeeds" [ $? = 0 ]
  check "$1: the settings" same_json "$2"
  check "$1: one restart" [ "$(restarts)" = 1 ]
  check "$1: no other file is left" no_leftovers
  unchanged "$1, second run"
}
unchanged() {
  local before; before="$(sha256sum "$config"; stat -c '%i %Y %a' "$config")"
  run; check "$1: succeeds" [ $? = 0 ]
  check "$1: file unchanged" [ "$(sha256sum "$config"; stat -c '%i %Y %a' "$config")" = "$before" ]
  check "$1: no restart" [ "$(restarts)" = 0 ]
}
stops() {
  local before; before="$(sha256sum "$config")"
  run; check "$1: stops with an error" [ $? = 1 ]
  check "$1: the error names the file" grep -qF "ERROR: " "$work/errors"
  check "$1: the error names the file" grep -qF "$config" "$work/errors"
  check "$1: file untouched" [ "$(sha256sum "$config")" = "$before" ]
  check "$1: no other file is left" no_leftovers
}

given;                          merges 'no file' "{$limits}"
given '';                       merges 'empty file' "{$limits}"
given '{}';                     merges '{}' "{$limits}"
given '{"live-restore": true}'; chmod 600 "$config"
merges 'another key' "{\"live-restore\": true, $limits}"
check 'another key: rights kept' [ "$(stat -c %a "$config")" = 600 ]
given '{"log-opts": {"max-size": "1g", "compress": "true"}}'
merges 'other log options' '{"log-driver": "json-file", "log-opts": {"max-size": "10m", "max-file": "3", "compress": "true"}}'
given "{ $limits,   \"live-restore\":true }"; unchanged 'settings already there, in another layout'

for bad in '{"live-restore": true' '["a"]' '{} {}'; do
  given "$bad"; stops "malformed ($bad)"
  check "malformed ($bad): no restart" [ "$(restarts)" = 0 ]
done

# Docker refuses the merged file: the old one comes back, so the next installation tries again.
given '{"refused": 1}'; stops 'Docker does not start'
exit "$failed"
