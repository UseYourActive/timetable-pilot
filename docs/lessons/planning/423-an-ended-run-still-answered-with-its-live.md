---
date: 2026-12-28
---
# An ended run still answered with its live solution ([#423](https://github.com/UseYourActive/timetable-pilot/issues/423))

`TimetableService.finish` stores the end of a run and only then drops the live best solution. A read in between saw status SOLVED but got the live solution with its score; under the slow coverage run of PIT the test hit that window and the mutation shard stopped with "tests did not pass without mutation".
**Rule:** a read that depends on the end of a run asks the stored status first and uses the live solution only while the run is solving. Test such a window through the `onFinish` hook of the in-memory store, not by timing.
