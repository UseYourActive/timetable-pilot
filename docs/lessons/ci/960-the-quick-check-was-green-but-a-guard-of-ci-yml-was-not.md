---
date: 2026-12-30
---
# The quick check was green, but a test that guards `ci.yml` was not ([#960](https://github.com/UseYourActive/timetable-pilot/issues/960))

An `env:` block between `permissions:` and `steps:` of the job `design` turned the check `tools` red: `tools/ci/summary-workflow.test.mjs` wants the only write right directly before the steps. For a changed workflow the quick check runs only the tests in `tools/github/`, not those in `tools/ci/`.
**Rule:** after a change of `ci.yml`, also run `node --test tools/ci/*.test.mjs tools/design/*.test.mjs`; put new blocks of a job above its `permissions:`, and leave the test as it is.
