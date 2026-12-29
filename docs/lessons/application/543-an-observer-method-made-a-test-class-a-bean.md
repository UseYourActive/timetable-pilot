---
date: 2026-12-29
---
# An observer method made a test class a bean ([#543](https://github.com/UseYourActive/timetable-pilot/issues/543))

An `@Observes` method in `TimetableStore` made its test subclass `MemoryRuns` a bean too, so every `@QuarkusTest` stopped with "Ambiguous dependencies"; Surefire showed it only as "TestEngine with ID 'archunit' failed to discover tests". The quick check was green, because it runs no component test.
**Rule:** put an observer into a small bean of its own (`ChangedDatesObserver`), not into a class that tests extend; when ArchUnit fails to discover tests, look for "Caused by" further up in the log.
