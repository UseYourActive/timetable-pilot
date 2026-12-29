---
date: 2026-12-26
---
# Ports that were already taken ([27fed74](https://github.com/UseYourActive/timetable-pilot/commit/27fed74))

8080 and 8090 were used by other programs, and scripts could stop the database of another project.
**Rule:** the server uses 8095 locally. Scripts check the port first and touch only containers of this project (ADR 0005).
