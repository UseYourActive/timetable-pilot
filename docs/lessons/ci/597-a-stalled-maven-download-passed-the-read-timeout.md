---
date: 2026-12-29
---
# A stalled Maven download passed the read timeout (2026-12-29, #597, run 52559700724)

The `backend` job of PR #849 failed in "Build plugins from Maven Central" although both limits of #846 were in place (CI built the merge with `main`): tries 1 and 2 ended after 480 s each, try 3 with the budget. The Maven cache had been restored, and `backend-services` passed the same step in under a minute at the same time. The log named no file and no "Read timed out", so the cause is unknown: `tools/ci/maven-plugins.sh` prints only lines with an error. Nothing was built, so a new commit was the repair.
**Rule:** a step that ends a silent command by its time limit also prints what that command was doing (its last lines, or a thread dump), otherwise the next repair is a guess.
