#!/usr/bin/env bash
# The memory of server-install.yml (#318): the memory of every running container of the project `timetable`
# (docker stats --no-stream) and their sum in MiB, written to stdout and, in GitHub Actions, to the job summary.
#   .github/scripts/memory-in-use.sh "with monitoring"
set -euo pipefail
label="${1:?name what is measured}"
table="$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' | awk '$1 ~ /^timetable-/ {
  v = $2; u = $2; sub(/[A-Za-z]+$/, "", v); sub(/^[0-9.]+/, "", u)
  f = (u == "GiB") ? 1024 : (u == "MiB") ? 1 : (u == "KiB") ? 1 / 1024 : 1 / 1048576
  printf "| %s | %.0f MiB |\n", $1, v * f; s += v * f
} END { printf "| **sum** | **%.0f MiB** |\n", s }')"
out="$(printf '### Memory %s\n\n| Container | Memory |\n| --- | --- |\n%s\n' "$label" "$table")"
echo "$out"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "$out" >> "$GITHUB_STEP_SUMMARY"; fi
