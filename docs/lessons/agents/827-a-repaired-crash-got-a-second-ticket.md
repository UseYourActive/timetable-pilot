---
date: 2026-12-29
---
# A repaired crash got a second ticket (2026-12-29, [#827](https://github.com/UseYourActive/timetable-pilot/issues/827))

The improver crashed once (run 52494127709). #821 repaired the cause at 10:37, but the improver had not run again, so its newest run was still the old crash. Eleven minutes later `unstick.mjs` opened the same ticket again. For failed workflows on `main` it already looked at the time the ticket was closed, for agent runs it did not.
**Rule:** an alarm about the newest run compares its start with the closing of the last ticket for it; only a run that began after the repair says something about the repair (`crash.test.mjs` checks it).
