---
date: 2026-12-29
---
# SonarQube followed a missing parameter into an entity that threw ([#883](https://github.com/UseYourActive/timetable-pilot/issues/883))

`Semester.parse` threw an `IllegalArgumentException` for a missing `semester`. The 400 was intended, but rule `javabugs:S6416` followed the null from the resource into the entity and counted it as a bug, so the quality gate of PR #905 failed (reliability D).
**Rule:** let the entity return an `Optional` for a missing or unknown value, and refuse the request in the resource with a `BadRequestException` around `ProblemMappers.problem`.
