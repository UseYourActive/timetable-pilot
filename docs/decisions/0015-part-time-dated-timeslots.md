---
status: accepted
date: 2026-12-26
decision-makers: solver engineer (ticket #46)
---

# Part-time classes: dated timeslots in the weekly solution

## Context and Problem Statement

R9 asks for part-time classes on real dates between a start and an end date chosen by staff. The
official part-time sheets (`docs/reference/example-part-time-im-course-1-week-{1,2,3}.png`) show
one row per calendar date, Monday to Saturday, holidays shaded grey (07.09.2026), 3-hour blocks at
8:15–11:00 and 14:15–17:00, 2-hour blocks at 11:15–13:00 and 17:15–19:00, and a free
13:15–14:00 column. Their header has no stream cell; the specialty spans two columns. Part-time teachers also teach full-time classes, so the two must not clash.

## Considered Options

1. **A second kind of timeslot in the same solution**: `Timeslot` gets an optional date.
2. **Own planning solution for part-time study**, as for exams (ADR 0012), solved after the weekly one.

## Decision Outcome

Chosen option 1. `Timeslot(day, startHour, date)`: a weekly slot has no date; a dated slot's day is
the date's weekday. One solver run holds full-time and part-time classes, so teacher and room
clashes between them are ordinary R10 conflicts, and every rule, weight, explanation, pin and move
works for both.

- **Clashes** (`Lesson.meets`): two weekly classes meet in overlapping weeks; two dated classes on
  the same date; a dated and a weekly class on the same weekday only when the date falls in one of
  the term weeks of the weekly class (`timetable.term.start-date`, `TermCalendar`). Weekly
  teacher commitments (R11) block a date only from the term start.
- **Dated absences** (R11, #531): `ProblemBuilder` gives each `Teacher` their `DatedAbsence`s. A
  part-time class on the date of an absence, at overlapping hours of the part-time grid, breaks
  `teacher-unavailable`, before the term start too; a class that also overlaps a weekly commitment
  counts once. Weekly classes ignore absences: one date does not move a class of the whole term,
  they need a substitute. `PartTimeCapacity` takes the blocks of an absence off the free ones.
- **Per-day rules** (R6, R13) count by `CalendarDay`: a weekday, or a date for a part-time
  class, so two Tuesdays of the period are two days. R7 (no lectures-only day) counts the weekly
  timetable only: the official part-time sheets have dates with lectures only.
- **Period and holidays**: a problem fact `PartTimePeriod(start, end, holidays)`. A part-time class
  gets the timeslots of the teaching dates (Monday–Saturday, no holidays) and the part-time block
  starts as candidates. Hard rules `part-time-period`, `part-time-holiday` and `part-time-block`
  (R9) report a pinned or hand-moved class that breaks them. The holidays are the non-teaching
  days of the academic calendar (#47) within the period; the former setting
  `timetable.part-time.holidays` is gone.
- **Sheets**: the academic hours stay the same 13 indexes; only their labels differ. `TimeGrid.partTimeHours()`
  (contract `TimeGrid.partTimeHours`) labels hour 6 as 12:15–13:00 and hour 7, the break, as
  13:15–14:00. A sheet whose days carry dates uses these labels and the part-time header (no
  stream) in the web client and in the HTML export.

### Consequences

- Good: no second solver, no cross-solution clash checks; ConstraintVerifier tests cover both forms.
- Good: the stored assignment needs one more nullable column, the date.
- Bad: the value range of a part-time class grows with the period (17 teaching dates × 2 blocks); fine for
  the 41 sample rows.
- Bad: when the data gives a teacher more part-time sessions than free blocks, clashes are
  unavoidable; `PartTimeCapacity` lists such teachers as the cause of the teacher-conflict and
  teacher-unavailable violations (sample: two teachers, -6 hard after 60 s, Q001).
- Neutral: R7 (no lectures-only day), R17 (no day with a single class, #881), R18 (no 7:15 start after an evening until 19:00 or later, #882), R19 (no change of building between two classes in a row, #885) and R20 (no teacher day above 8 academic hours, #996) are left to the weekly timetable.
