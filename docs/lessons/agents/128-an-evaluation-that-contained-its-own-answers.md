---
date: 2026-12-26
---
# An evaluation that contained its own answers ([#128](https://github.com/UseYourActive/timetable-pilot/pull/128))

The copy used to test an agent still knew the current `main`, with the real solution and the hidden tests.
**Rule:** remove every reference to newer history before testing an agent on an old task.
