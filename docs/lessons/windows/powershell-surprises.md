---
date: 2026-12-26
---
# PowerShell surprises ([ed60edf](https://github.com/UseYourActive/timetable-pilot/commit/ed60edf))

A parameter was overwritten because names ignore upper and lower case, and Bulgarian JSON was read with the wrong encoding.
**Rule:** use distinct names, and always give `-Encoding utf8`. Scripts must work in PowerShell 5.1 and 7.
