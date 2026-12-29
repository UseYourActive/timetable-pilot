---
date: 2026-12-26
---
# SonarQube did not find the project ([#91](https://github.com/UseYourActive/timetable-pilot/pull/91))

"Maven session does not declare a top level project": the analysis ran with `-pl` but without the root project.
**Rule:** keep `.` in the `-pl` list of the analysis.
