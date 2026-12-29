---
date: 2026-12-26
---
# A rule that joins a problem fact is silent without it ([#21](https://github.com/UseYourActive/timetable-pilot/issues/21))

R6 now joins `DailyHoursLimits`. A ConstraintVerifier test that gives only lessons gets no match at all, so
`penalizesBy(0)` passes whatever the rule does, and a solution without the fact loses the rule.
**Rule:** `Timetable` always holds the fact (the default when nothing is set), and every test of such a rule gives
the fact explicitly, as the R6 and R9 tests in `PlanningRulesTest` do.
