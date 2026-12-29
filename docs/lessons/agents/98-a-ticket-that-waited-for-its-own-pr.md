---
date: 2026-12-26
---
# A ticket that waited for its own PR ([#98](https://github.com/UseYourActive/timetable-pilot/issues/98))

A criterion needed a check that runs only on a PR, but the PR was opened only for finished work: 19 runs for nothing.
**Rule:** a run without progress opens the PR (`afterBuild`). Criteria must be provable before the PR, or say that the PR proves them.
