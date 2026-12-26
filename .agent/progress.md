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

## Done (run 2)
- Import: `LessonAssembler` builds part-time drafts (same grouping as full-time; key prefix `<pkId>/z`) and
  `Draft.toPartTimeSpecs`: one 3-hour LessonSpec per week of the range, id `<draftId>/s<k>`, groups with
  specialty + `LessonAssembler.PART_TIME_SUFFIX` (" (задочно)"), weeks = full term (unused for dated slots).
  `ImportResult.partTimeLessons` (8th field; 7-arg constructor kept).
- `SettingsStore.partTimePeriod()` / `savePartTimePeriod` / `partTimeDefault()` (keys `part-time-start-date`,
  `part-time-end-date`, `part-time-holidays` in app_setting, no migration); defaults in application.properties
  `timetable.part-time.{start-date,end-date,holidays}` = 2026-08-31, 2026-09-19, 2026-09-07.
  `FixedSettings` overrides it with `defaultPartTimePeriod()`.
- `TimetableService.problem` uses the 6-arg `ProblemBuilder.build` with the settings period → part-time
  sessions are solved together with full-time classes.
- `Assignment` has `@Nullable LocalDate date` (5-arg constructor kept) and `timeslot()`; `Assignments.of/apply`
  store and restore the date (JSON, no migration).
- Tests: LessonAssemblerTest (`every_part_time_row_becomes_part_time_sessions` = 41 rows covered,
  `a_part_time_row_is_one_3_hour_session_per_week_of_its_range`, `part_time_groups_are_not_the_full_time_groups`),
  AssignmentsTest `a_part_time_class_keeps_its_date`, SettingsStoreTest (component, CI only)
  `the_part_time_period_defaults_to_the_official_sheets_and_can_be_saved`. check.mjs green.

- API done: `Settings` has optional `partTimeStartDate`, `partTimeEndDate`, `partTimeHolidays`; PUT saves them
  when both dates are given, 400 for one date only or end before start; component tests in
  `SettingsResourceTest` (`the_part_time_period_can_be_chosen` resets the default at its end).
  `frontend/src/api/schema.d.ts` is generated (not tracked).

## Done (run 3)
- Sheets: `SheetEntry.date`, `SheetDay.date/holiday` (also optional in the API contract); a part-time cohort
  (dated entries or dated candidates) gets one sheet per week of the period (`PartTimePeriod.weeks()`, key
  `<cohort>/<n>`), rows Mon–Sat labelled "dd.MM.yyyy г.", holiday all cells shaded; `SheetLayout.layoutDates`;
  filters keep the dated layout and drop sheets whose classes all fail a teacher/text filter.
  Test `export/control/PartTimeSheetsTest` (6).
- Sample solve 60 s (server from setup, before the fix below): 421 classes (251 + 170 part-time sessions),
  0 unassigned, -44hard/-1549soft (37 teacher conflict, 7 teacher unavailable). Main baseline 0hard/-286soft (Q001).
- Fix: term start `timetable.term.start-date` (2026-09-14) is in `PartTimePeriod.termStart` → `Lesson.termStart`
  of part-time lessons; `Lesson.meets`: a date meets a weekly class only if `TermCalendar.week(termStart, date)`
  is one of its weeks (dates before the term meet nothing weekly). `TermCalendar` also used by Substitutions.
  Tests: PlanningRulesTest R9_PartTimeClashes (+3), ProblemBuilderTest `part_time_classes_know_when_the_full_time_term_starts`.

- After the term fix, 60 s: 421 classes, -36hard/-1063soft (24 teacher conflict part-time↔part-time, 12 unavailable).
  Cause: same part-time lecture for many specialties was a session each (Н. Арабаджиева-Калчева 49 sessions,
  only 34 three-hour blocks per teacher in the period).
- Import: part-time lectures with the same discipline, course and weeks in one perfokarta are one stream across
  specialties (key without specialty, duplicate label check per specialty) → open question R9e. Test
  `LessonAssemblerTest.a_part_time_lecture_for_several_specialties_is_one_stream`. R9f recorded too.
- 60 s after the stream: 364 classes (251 + 113), 0 unassigned, -14hard/-1920soft: 7 teacher conflict (Копчев:
  35 lab sessions > 34 blocks, infeasible by data; Ирена Иванова), 7 teacher unavailable (Ирена Иванова, weekly
  commitments on part-time dates before the term).
- Fix (committed, NOT yet measured): `TeacherUnavailable` uses `Lesson.inTerm()`: weekly commitments block a
  part-time date only from the term start. Test PlanningRulesTest `weekly_commitments_block_part_time_dates_from_the_term_start_only`.

## Done (run 4)
- 60 s after the TeacherUnavailable fix: 364 classes, 0 unassigned, -5hard/-807soft (5 teacher conflict:
  Ирена Иванова 3, Копчев 2; R7 -260 soft mostly part-time dates).
- R7 (LecturesOnlyDay) counts the weekly timetable only (`day.date() == null`); test
  PlanningRulesTest R7 `a_part_time_date_with_only_lectures_is_fine`; ADR 0015 updated (also term-week clashes).
- `PartTimeCapacity`: teachers whose part-time sessions exceed free 3-hour blocks (period blocks minus weekly
  classes/commitments in term weeks); `ViolationSummary.causes` (6-arg, 5-arg kept), contract
  `ConstraintViolation.causes` (optional), filled for R10 in `TimetableService.violations` and moves;
  frontend `ViolationsList` shows causes as info alerts (+ test). Test `PartTimeCapacityTest` (6).
  Sample data: Копчев 35 sessions > 34 blocks; Ирена Иванова 32 sessions vs ~29 free blocks.
- `Moves.apply` refuses a part-time class ("Задочните занятия не се местят ръчно"), MovesTest.

## Next
0. Restart with `node tools/workspace/setup.mjs` (it rebuilds; ~25 s), solve 60 s
   (POST /api/timetables {datasetId, timeLimitSeconds:60}), record score. Main baseline 0hard/-286soft.
   Expected leftovers: Копчев (35 > 34 blocks) → explain it: e.g. a warning/explanation listing teachers whose
   part-time sessions exceed the blocks of the period (2 × teaching dates), or record in Q001/PR as data-infeasible.
   Also compare the full-time part of the score (soft rule R7 "lectures only" counts part-time dates; consider
   whether R7/R13 should skip part-time lessons — soft -1040 from R7 after the stream change).
1. (done) settings API.
2. Rows/sheets: check `TimetableRow`/rows endpoint exposes the date of a dated lesson (add `date` to the row DTO);
   SheetLayout + HTML export: part-time sheet with dated rows (Mon–Sat per week, blocks 8:15–11:00, 14:15–17:00,
   break 13:15–14:00, holidays grey) vs `docs/reference/example-part-time-im-course-1-week-1.png`; structure test.
3. Frontend: SettingsPage has part-time from/to date fields and a comma-separated holiday field (done, no
   page test yet: add one per agents/playbooks/client-page.md). GeneratePage hint still open.
4. Moves (`TimetablesResource:154`) build weekly timeslots only; moving part-time by hand is out of scope, but a
   move of a dated lesson should be rejected with a clear message (check).
5. Test "all 41 rows planned or explained" end-to-end: solve the sample (short limit) and assert every part-time
   lesson is assigned or explained by a violation; full-time + part-time teacher has no clash (PlanningRulesTest
   R9_PartTimeClashes covers the rule level).
6. Score before/after on sample (main vs branch, 60 s) into Q001 and the PR. Note the score now includes the
   part-time sessions (more classes), so compare also the full-time part.
7. Spec/ADR 0015: mention settings keys, session expansion, specialty suffix; README of data dictionary if needed.

## Assumptions
- A weekly class meets every date of its weekday (no term-start mapping yet).
- Sundays are never teaching days; Saturdays are (official sheets run Mon–Sat).
- Default holiday list: to be configured (`timetable.part-time.holidays`), sample 07.09.2026.
- A part-time row with weeks "a-b" is (b-a+1) 3-hour sessions (R9a, implemented).
- Part-time groups are separate (R9c); default period from configuration, saved one wins (R9d).
- A solved run re-reads the current period when loaded; changing the period later may leave stored dates outside it.

## Dead ends
- none
