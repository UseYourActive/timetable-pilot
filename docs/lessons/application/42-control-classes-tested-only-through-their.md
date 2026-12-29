---
date: 2026-12-29
---
# Control classes tested only through their endpoint lowered the mutation score ([#42](https://github.com/UseYourActive/timetable-pilot/issues/42), [#312](https://github.com/UseYourActive/timetable-pilot/issues/312))

`StudentTimetables` (#42) was covered by component tests alone, `PlanningMetrics` and `ImportMetrics` (#312) by `@QuarkusTest` tests that scrape `/q/metrics`. PIT runs neither, so 30 mutants of the first and 21 of 24 of the other two were not caught, and the score fell to 78 % and 79 %.
**Rule:** every new `control` class gets its own plain unit test, even when a component test already covers it end to end; dependencies that need a database or a solver are replaced by small in-memory stand-ins. For metrics: a `SimpleMeterRegistry`, asserting counts, durations and gauge values.
