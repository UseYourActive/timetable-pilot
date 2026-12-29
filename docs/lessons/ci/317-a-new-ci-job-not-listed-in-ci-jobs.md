---
date: 2026-12-28
---
# A new CI job not listed in `CI_JOBS` (2026-12-28, [#317](https://github.com/UseYourActive/timetable-pilot/issues/317), tools check)

The job `alerts` was added to the `needs` of `ci-ok`, but not to `CI_JOBS` in `tools/orchestrator/decide.mjs`, and `checks-watch.test.mjs` failed.
**Rule:** a job added to `ci-ok` also goes into `CI_JOBS`.
