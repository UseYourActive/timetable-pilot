---
date: 2026-12-26
---
# Changing the gate guard blocks its own PR ([#75](https://github.com/UseYourActive/timetable-pilot/pull/75))

The guard always runs the version on `main`, so a dependency update of its action could never pass.
**Rule:** `gate-guard.yml` uses no actions, only plain Git.
