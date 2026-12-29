---
date: 2026-12-26
---
# An interrupted run came back in the wrong role ([#92](https://github.com/UseYourActive/timetable-pilot/pull/92))

Ideas that stopped halfway would have been resumed by a backend developer.
**Rule:** the role of resumed work comes from its labels, in one function (`roleOf` in `decide.mjs`) with tests.
