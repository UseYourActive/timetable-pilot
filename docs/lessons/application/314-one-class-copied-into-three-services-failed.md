---
date: 2026-12-28
---
# One class copied into three services failed the quality gate (2026-12-28, #314)

`RequestNumber` and `RequestNumberFilter` were copied into `timetable-app`, `timetable-export` and `timetable-auth`, because no module was shared by all three. All tests passed, but SonarCloud measured 26 % duplicated new lines against a limit of 3 %.
**Rule:** code that more than one service needs goes into a plain library module (like `timetable-render`, `timetable-requests`), with `META-INF/beans.xml` when it holds a bean. Never copy it, and never exclude it from the duplication check.
