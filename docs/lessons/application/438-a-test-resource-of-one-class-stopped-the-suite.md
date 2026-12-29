---
date: 2026-12-29
---
# A test resource of one class stopped the whole suite, not its own run (2026-12-29, [#438](https://github.com/UseYourActive/timetable-pilot/issues/438), PR #798)

`StartupLogTest` was the first test of `timetable-app` with a `@WithTestResource` of its own. Alone it passed; in the whole suite Quarkus stopped before the first test ("Quarkus tests would fail with corrupted application errors"), because `junit-platform.properties` of the module hid the class order of Quarkus. The file now names that order itself. The new order then broke `StudentExamsResourceTest`: `ExamCalendarsResourceTest` had left a published run with `{}` instead of a list of placements, which until then ran later.
**Rule:** after the first test profile or test resource in a module, run the whole suite of the module, not only the new class; a `junit-platform.properties` of a module that has `@QuarkusTest` classes keeps `junit.jupiter.testclass.order.default` of Quarkus. Rows that a test leaves behind have the shape the server writes.
