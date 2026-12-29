---
date: 2026-12-29
---
# A stored class outside its candidate rooms could not be scored ([#891](https://github.com/UseYourActive/timetable-pilot/issues/891))

After a room was closed, the sheets still showed its classes, but every read with a score (violations, moves, pins) failed: "assigned to the entity, but it is outside of the related value range". Unit tests of `Assignments.apply` were green, because they never score.
**Rule:** when stored placements are put back, make the stored value a candidate of that entity (`Lesson.keepRoom`, `Exam.keepRoom`, `Exam.keepSlot`), and test the read with `SolutionManager`, not only the placement.
