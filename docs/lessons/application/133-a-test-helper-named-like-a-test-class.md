---
date: 2026-12-26
---
# A test helper named like a test class ([#133](https://github.com/UseYourActive/timetable-pilot/issues/133))

`RuleUnderTest` held no tests, but its name ends in `Test`, so SonarQube (`java:S2187`) reported it as a test class with no tests, at BLOCKER level.
**Rule:** helpers under `src/test` do not start or end with `Test`, `Tests` or `TestCase`; name them after what they give (`RuleConstraint`, `LessonMother`).
