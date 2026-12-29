---
date: 2026-12-28
---
# A green PR turned `main` red, because the quality gate had not run on it (2026-12-28, [#601](https://github.com/UseYourActive/timetable-pilot/issues/601))

PR #485 added `curl -fsSL` to `.github/actions/agent/action.yml`. A PR that changes only `.github/` (without `ci.yml`), docs or tools leaves out the `backend` job (`tools/ci/paths.mjs`), and with it the SonarQube gate, which does read `.github/`. On `main` everything runs: githubactions:S6506 (a redirect may leave HTTPS) lowered the security rating of the new code to C, and every run on `main` failed until the line was fixed, whatever the newer commits changed.
**Rule:** a `curl` that follows redirects gets `--proto '=https'`; `tools/github/workflows.test.mjs` checks all of `.github/` in the `tools` job, which runs on every PR. Since #638 the job `sonar-github` asks the quality gate in such a PR. When the gate fails on `main`, ask it for its failed condition and the open findings first: the newest commit is often not the one that caused it.
