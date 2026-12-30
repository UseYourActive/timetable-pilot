---
date: 2026-12-29
---
# A test resource of one class stopped the whole suite, not its own run (2026-12-29, [#438](https://github.com/UseYourActive/timetable-pilot/issues/438), PR #798)

`StartupLogTest` was the first test of `timetable-app` with a `@WithTestResource` of its own. Alone it passed; in the whole suite Quarkus stopped before the first test ("Quarkus tests would fail with corrupted application errors"), because `junit-platform.properties` of the module hid the class order of Quarkus. The file now names that order itself. The new order then broke `StudentExamsResourceTest`: `ExamCalendarsResourceTest` had left a published run with `{}` instead of a list of placements, which until then ran later.
A resource of one class also starts the service and every other resource of the module again: in `timetable-auth` that was a second Keycloak, 21 to 40 s in each run, until the resource got the scope of the whole module ([#963](https://github.com/UseYourActive/timetable-pilot/issues/963)).
**Rule:** give a test resource `scope = TestResourceScope.GLOBAL` unless the other classes must run without it, and let `inject` skip foreign classes; after the first test profile or test resource in a module, run the whole suite of the module, not only the new class; a `junit-platform.properties` of a module that has `@QuarkusTest` classes keeps `junit.jupiter.testclass.order.default` of Quarkus. Rows that a test leaves behind have the shape the server writes.
