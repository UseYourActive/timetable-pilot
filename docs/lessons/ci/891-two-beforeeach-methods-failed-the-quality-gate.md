---
date: 2026-12-29
---
# A second `@BeforeEach` in a test failed the quality gate ([#891](https://github.com/UseYourActive/timetable-pilot/issues/891))

A test class got a second `@BeforeEach` method next to the old one. SonarQube reports that as java:S8745, a reliability problem, so the rating dropped to C and `backend` and SonarCloud were red, although every test had passed. The quick check does not know the rule.
**Rule:** one `@BeforeEach` and one `@AfterEach` per test class; extend the method that is there, and put what every test needs before an early return.
