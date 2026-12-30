---
date: 2026-12-30
---
# The quick check was green, but a test that guards `ci.yml` was not ([#960](https://github.com/UseYourActive/timetable-pilot/issues/960))

An `env:` block between `permissions:` and `steps:` of the job `design` turned the check `tools` red: `tools/ci/summary-workflow.test.mjs` wants the only write right directly before the steps. For a changed workflow the quick check ran only the tests in `tools/github/`, not those in `tools/ci/`. Since [#969](https://github.com/UseYourActive/timetable-pilot/issues/969) it runs every test that reads a workflow, so nobody has to run them by hand.
**Rule:** put new blocks of a job above its `permissions:`, and leave the test as it is. A new test that reads a workflow names its path with `.github/workflows` in the file, so the quick check finds it, and does not go into `tools/ci/ci.test.mjs`, which only CI runs.
