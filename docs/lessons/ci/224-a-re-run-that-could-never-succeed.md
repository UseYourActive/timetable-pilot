---
date: 2026-12-26
---
# A re-run that could never succeed (2026-12-26, [#224](https://github.com/UseYourActive/timetable-pilot/issues/224))

"Docs site" failed once on a passing Pages error. The automatic re-run of the failed job (`unstick.mjs`) uploaded a second artifact named `github-pages` into the same run, and `deploy-pages` refuses two artifacts of one name, so the re-run failed for certain.
**Rule:** a job that may be re-run must not depend on being the first attempt: name artifacts per attempt (`${{ github.run_attempt }}`). Prevented by `tools/github/workflows.test.mjs`, which the quick check runs for every changed workflow.
