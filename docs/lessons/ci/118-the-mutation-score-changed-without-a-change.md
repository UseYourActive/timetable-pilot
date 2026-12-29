---
date: 2026-12-28
---
# The mutation score changed without a change of the code (2026-12-28, [#118](https://github.com/UseYourActive/timetable-pilot/issues/118), run 52314070642)

A branch with only thesis texts had 1312 to 1316 of 1651 planted faults detected from run to run; 1313 are 80 %, so `mutation` went red at random. PIT counts a fault as detected when the run of its tests exceeds the time limit, and on a slow runner that happened to seven faults that no test asserted.
**Rule:** when the score moves and the Java code did not, compare the `mutations.xml` of two runs (artifacts `mutation-report-*`) and look for faults that are `TIMED_OUT` in one and `SURVIVED` in the other; give each an assertion. Never just start CI again. The seven have one now.
