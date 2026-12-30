---
date: 2026-12-28
---
# A wait without a budget of its own cannot say what it waited for (2026-12-28, [#388](https://github.com/UseYourActive/timetable-pilot/issues/388))

The step limit of 5 minutes counted the time that another job queued for a runner (runs 52206713764 and 52212681132) and cancelled the wait without a reason. Taking the limit away (#327) let the wait go on, but a long queue would then have ended with the cancelled job, again without a reason.
**Rule:** a wait for another job of the run has its own budget, larger than any queue it may meet and smaller than the limit of its step, and says whether the other job is queued or running. `tools/ci/wait-artifact.sh` logs `is still queued` once a minute and fails after `BUDGET` (1200 s) with the job and its status. When that error says `queued`, no runner was free: leave the code alone and start CI again with a new commit. `tools/ci/ci-workflow.test.mjs` keeps the step limit above the budget.
