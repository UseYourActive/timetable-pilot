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

- 60 s after R7 + capacity: 364 classes, 0 unassigned, -6hard/-512soft; all hard (R10 4, R11 2) from Копчев and
  Ирена Иванова, both listed as causes; recorded in Q001. Capacity causes also on R11.
- PartTimeCapacityTest sample test: 41 part-time rows → sessions all with 34 candidate blocks and rooms; short
  teachers exactly Иванова (32/29) and Копчев (35/34) before any weekly class is placed.
- SettingsPage.test.tsx; GeneratePage title/hint mentions the part-time period; spec + ADR 0015 docs.
- HTML export of the sample run shows dated sheets (31.08.2026 г. …, holiday 07.09).

## Done (run 5)
- CI red: TimetablesResourceTest.sheets_follow_the_official_layout expected `[0].days.size()==5`, but
  sheet 0 of the sample is now a dated part-time week (6 days). Test now checks a weekly sheet (Mon–Fri labels)
  and a part-time sheet (dates, ≤6 days, labels "dd.MM.yyyy г."). Not run locally: Maven Central gave HTTP 429
  and setup/check failed offline; CI must confirm.

## Done (run 6)
- CI run 51891001021: all tests green (TimetablesResourceTest 11/11); backend, container and mutation
  failed only on spotless format of TimetablesResourceTest (jsonPath chain on one line). Fixed; check.mjs ok.

## Done (run 7, review findings)
- ui-tester 1 (sheet header): contract `TimeGrid.partTimeHours` from `TimeGrid.partTimeHours()` (hour 6 = 12:15–13:00,
  hour 7 = break 13:15–14:00, others as weekly). `HtmlRenderer` and `SheetView` use them for a sheet whose days have
  dates, and the part-time header has no "поток" cell; the specialty spans 2 columns, as on the official sheet.
  Tests: HtmlRendererTest `a_part_time_sheet_has_the_part_time_hours_and_no_stream`, SheetView.test.tsx (2 new),
  TimeGridTest `part_time_sheets_label_the_noon_hour_and_the_break_as_the_official_sheets`, CatalogResourcesTest time-grid.
- ui-tester 2 (one date only): SettingsPage refuses to save and shows "Въведете и двете дати…" (no PUT).
- ui-tester 3 (holiday format): `parseHolidays` in lib/format.ts accepts 2026-09-07, 07.09.2026 and "07.09.2026 г.";
  an invalid date gives "Невалидна дата на празник: …" and no PUT. Tests in SettingsPage.test.tsx.
- Minor: the generate page labels a dataset "N седмични занятия, M задочни реда".
- code-reviewer 1: open question R9g (31.08 class across the break). 2: fixed by the labels above. 3: kept on
  purpose: under a teacher/text filter, sheets without a matching class are noise, for weekly sheets too.
  4: `.agent/progress.md` is part of the pipeline (role instructions say to keep it current).
- spec + ADR 0015 updated. check.mjs ok; timetable-render tests 4/4.

## Next
- Nothing open. If CI is red, follow agents/playbooks/failed-ci.md.

## Assumptions
- A date meets a weekly class only in its term weeks (term start `timetable.term.start-date`).
- R7 applies to the weekly timetable only; part-time dates may have lectures only (official sheets).
- Part-time classes are not moved by hand (out of scope); a move is refused with a reason.
- Sundays are never teaching days; Saturdays are (official sheets run Mon–Sat).
- Default holiday list: to be configured (`timetable.part-time.holidays`), sample 07.09.2026.
- A part-time row with weeks "a-b" is (b-a+1) 3-hour sessions (R9a, implemented).
- Part-time groups are separate (R9c); default period from configuration, saved one wins (R9d).
- A solved run re-reads the current period when loaded; changing the period later may leave stored dates outside it.

## Dead ends
- none
