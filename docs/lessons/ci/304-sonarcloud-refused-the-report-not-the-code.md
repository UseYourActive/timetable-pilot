---
date: 2026-12-28
---
# SonarCloud refused the report, not the code (#304, run 52251662879)

The backend job of #304 failed although `verify` ended with BUILD SUCCESS: the Sonar step analysed everything and then logged `Failed to upload report - HTTP code 502`. The change touched only `ci.yml`, a test and docs; every other job passed.
**Rule:** before touching code for a red `backend` job, read the end of its log. A 5xx from SonarCloud after a successful build is an outage, not a finding; a new commit runs the check again, since agents cannot re-run jobs.
On the next commit (run 52255241753) `backend` passed and `container` failed instead: `TimetableServiceIT.initializationError`, because Docker Hub answered `Status 403: ... Request blocked` for `testcontainers/ryuk:0.14.0`. The same job had passed on the commit before, with the same files. A 403 or 429 from a registry in a Testcontainers start is the runner's address, not the test.
The commit after that failed `tools` for a real reason: CI tests the merge with `main`, and `main` had meanwhile gained the `e2e` job (#357) with `cache: maven` in flow style and no `cache-dependency-path`; the new test named it. A test over a list of jobs guards the jobs that come later too, so merge `main` before reading such a failure as flaky.
