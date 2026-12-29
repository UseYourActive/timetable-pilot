---
date: 2026-12-28
---
# A shell script ended silently under pipefail ([#353](https://github.com/UseYourActive/timetable-pilot/issues/353), server-install.yml)

`deploy/sample.sh` read its state with `sed … file | tail` in `x="$(state …)"`. On a new installation the file did not exist, so with `set -euo pipefail` the assignment failed and the script ended before it imported or logged anything. The same call inside `[ "$(state …)" = yes ]` survived, which hid the bug.
**Rule:** a helper used in command substitutions never fails for an expected case (missing file, no match), and a script that must say what is missing has an `ERR` trap that names the line.
