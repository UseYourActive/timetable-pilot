---
date: 2026-12-28
---
# The Sonar step gave up while the job it waited for was still queued (2026-12-28, [#82](https://github.com/UseYourActive/timetable-pilot/issues/82), run 52212681132; [#327](https://github.com/UseYourActive/timetable-pilot/issues/327), run 52197712206)

The backend job waits for the artifacts of `frontend` and `backend-services` (`tools/ci/wait-artifact.sh`) under a step limit of 5 minutes, assuming they run next to it. The mutation shards took the runners first: on #82 both jobs started 15 minutes late, on #327 `backend-services` waited 18 minutes, so `backend` was red and Sonar never ran, while every check of the change passed.
**Rule:** a red `backend` whose failed step is "Client coverage ... uploaded (#196)" without the script's own `::error::` line is a runner queue, no fault of the change: compare the `started_at` of `frontend` and `backend-services` with the step's end before touching code, then start CI again with a new commit. Since #388 the wait names the queue itself (next lesson).
**Rule:** a step that waits for another job gets no timeout shorter than that job's queue time plus run time. Let the wait stop once the other job has ended, and let a budget of its own end a hang (#388).
