---
date: 2026-12-29
---
# Git hid the real names of changed files, so CI chose the wrong jobs (2026-12-29, [#737](https://github.com/UseYourActive/timetable-pilot/issues/737))

`git diff --name-only` prints names with Cyrillic letters in quotes with octal codes, and a moved file by its new name only. So a change of a thesis appendix ran every slow job but not the build of the thesis, and a server file moved to `docs/` ran none.
**Rule:** a script that compares names from git with patterns uses `--no-renames -z` and splits at `\0`; in a shell pipe, `git -c core.quotePath=false diff --name-only --no-renames`. Test it with real commits, a Cyrillic name and a moved file among them, as `tools/ci/ci.test.mjs` does, and without the git settings of the developer.
