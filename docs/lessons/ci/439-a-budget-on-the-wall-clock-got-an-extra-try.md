---
date: 2026-12-28
---
# A budget on the wall clock got an extra try (2026-12-28, [#439](https://github.com/UseYourActive/timetable-pilot/issues/439), [#411](https://github.com/UseYourActive/timetable-pilot/issues/411))

`tools/ci/maven-plugins.sh` measured its budget with `date +%s%3N`. On runs 52235275783 and 52250229034 the wall clock of the fresh runner went back about 0.7-0.9 s while `timeout` ended try 1, so the script still saw budget left and started try 2; the test `a try that outlasts the budget is ended ...` failed and passed on the same commit.
In `tools/ci/wait-artifact.sh` a clock cut to whole seconds did the opposite (PR #786): 0.1 s across a second counted as 1 s, so a budget of 1 s was over at once.
**Rule:** a time budget that is compared with what `timeout` or `sleep` do is measured on a monotonic clock (`/proc/uptime` in bash, `performance.now()` or `process.hrtime` in Node), never on the wall clock, and not cut to whole seconds. A test of such a budget puts a fake `date` that steps back first on `PATH`.
The older test with a stopped `date` stayed green after the change but proved nothing any more, because the script no longer called `date`.
**Rule:** when code reads another clock (or another source), look for the tests that fake the old one, and show with a planted fault that they still fail.
