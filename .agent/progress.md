# Progress: #46 part-time planning between dates

## Done (run 1)
- `Timeslot(day, startHour, @Nullable date)`, `Timeslot.on(date, hour)`, `sameCalendarDay`.
- `CalendarDay` key: per-day rules (R6/R7/R13, `SharedStreams.groupDays`, `TeacherGaps`) count dates separately.
- `Lesson.meets(other)` replaces `getWeeks().overlaps` in Teacher/Room/StudentGroup conflict, SportLast, `clashesWith`.
- `PartTimePeriod(start, end, holidays)` problem fact (`Timetable.partTimePeriods`, empty list by default),
  `teachingDates()` (Mon–Sat, no holidays), `timeslots(length)`.
- `TimeGrid.partTimeStartHours`: 3h → hours 2 (8:15) and 8 (14:15); 2h → 5 (11:15) and 11 (17:15); hour 7 is the break.
- Rules `part-time-period`, `part-time-holiday` (also Sundays), `part-time-block`, all R9 hard, registered.
- Tests: `PlanningRulesTest` nested `R9_PartTimePeriod`, `R9_PartTimeHoliday`, `R9_PartTimeBlock`, `R9_PartTimeClashes` (15 tests, green).
- ADR 0015, spec part-time grid + R9 row.

- `ProblemBuilder.build(specs, partTimeSpecs, period, teachers, rooms, weights)`: part-time lessons get
  `period.timeslots(hours)` as candidates, period set as fact; test `ProblemBuilderTest.part_time_classes_get_the_dates_and_blocks_of_the_period`.
  Not yet called by `TimetableService`.
- `CalendarDay.toString()` gives the weekday label (ViolationExplainerTest relies on it) or "dd.MM.yyyy г.".
- Unit tests of planning.control, planning.entity, export.control: 195 run, 0 failures.

## Next
1. Import: `LessonAssembler` skips study form 3 (line ~157). Build part-time LessonSpecs instead: needs a flag
   (`LessonSpec.partTime` or a `StudyForm`), and part-time StudentGroups distinct from full-time ones
   (same specialty/course/"1а" exists in both) — e.g. language/specialty suffix or new field.
   Number of sessions: assumption below. Check where specs are stored (dataset tables) → database playbook.
2. Call the new `ProblemBuilder.build` overload from `TimetableService`: part-time lessons use `new Lesson(spec, rooms, period.timeslots(3))`
   and `timetable.setPartTimePeriods(List.of(period))`; without a period, part-time lessons are left out and explained.
3. API: `partTimeStart`, `partTimeEnd`, `holidays` on the solve request (openapi.yaml), stored date column for assignments
   (migration), `TimetableRow`/`Assignments` mapping of the date.
4. Frontend: date pickers on GeneratePage (Settings in spec); sheet with dated rows (SheetLayout + HTML export),
   holidays grey.
5. Test: all 41 sample rows planned or explained; sheet structure test vs official example.
6. Score before/after on sample (main vs branch, 60 s) into Q001 and the PR.

## Assumptions
- A weekly class meets every date of its weekday (no term-start mapping yet).
- Sundays are never teaching days; Saturdays are (official sheets run Mon–Sat).
- Default holiday list: to be configured (`timetable.part-time.holidays`), sample 07.09.2026.
- Proposed: a part-time row with weeks "a-b" is (b-a+1) 3-hour sessions (no hours field in the data). Not yet implemented; record in open-questions.

## Dead ends
- none
