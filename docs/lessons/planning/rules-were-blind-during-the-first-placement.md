---
date: 2026-12-26
---
# Rules were blind during the first placement ([0205eb8](https://github.com/UseYourActive/timetable-pilot/commit/0205eb8))

`forEach(Lesson.class)` skips classes without a room, so clashes were seen only after the times were fixed.
**Rule:** rules about time start from classes that have a time (`SharedStreams`), also without a room.
