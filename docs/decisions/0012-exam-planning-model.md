---
status: accepted
date: 2026-12-25
decision-makers: architect (ticket #33)
---

# Exam planning model: own solution, shared solver machinery

## Context and Problem Statement

The annotation asks for regular and resit exam schedules with a minimum number of days between a
group's exams, set separately for full-time and part-time study (F8), and for teachers' preferred
exam days and hours (F9). The same rules for levels, weights (F3) and explanation (F15) apply.

Exams differ from weekly classes in every planning dimension:

| | Weekly timetable | Exam schedule |
| --- | --- | --- |
| Time | one repeating week, weekday × academic hour, week sets | calendar dates of one session × exam start time |
| Entity | class of a subgroup or stream, 2–3 academic hours | one exam sitting of a discipline for a set of groups |
| Main rules | no overlap, gaps, daily hours | one exam a day, minimum days between exams |
| Input | perfokarta export | session settings + exam list (see the [exam findings](../reference/exam-findings.md)) |

We must decide the entities, the time grid, the input format and how much of the weekly solver is
shared.

## Considered Options

1. **Generalise `Lesson`/`Timetable`** so one planning solution holds both classes and exams.
2. **Own planning solution `ExamSchedule` in a new `exams` component**, reusing the solver
   machinery (constraint Strategy interface, level/weight configuration, score explanation, room
   catalog, group and teacher identity) and a second named Timefold solver.
3. **A separate exam service** (own container and database schema).

## Decision Outcome

**Option 2.** Option 1 mixes two time models in one entity: every weekly constraint would have to
filter out exams and vice versa, and score analysis would mix both. Option 3 duplicates the dataset,
room catalog and explanation code for no gain; the annotation lists the solver as one part of the
server. Option 2 keeps each model small and still shares everything that is not about time.

### Component and entities

New BCE component `bg.tuvarna.timetable.exams` (built by #34, #36, #37, #39):

| Kind | Class | Content |
| --- | --- | --- |
| Planning solution | `ExamSchedule` | session, slots, rooms, groups, teachers, exams, `ConstraintWeightOverrides`, `HardSoftScore` |
| Planning entity | `Exam` | one sitting: discipline, groups, examiners, students, form, duration, room type; variables `slot` and `room` |
| Problem fact | `ExamSession` | kind (`REGULAR`, `RESIT`), study form, first and last date, exam days, start times, minimum gap |
| Problem fact | `ExamSlot` | date + start time (+ derived end) |
| Problem fact | `TeacherPreference` (kind `PreferenceKind`) | teacher, dates or weekdays, time window, `PREFERRED` / `UNWANTED` / `UNAVAILABLE` |
| Problem fact | `WeeklyClass` | one class of the weekly timetable on one exam day: start, end, room, discipline, type, teacher, and the examiners who are that teacher (#902) |
| Shared facts | `Room`, `StudentGroup`, `Teacher` | from `planning.entity`, unchanged |

### Time grid

* An exam slot is a **calendar date × start time**. Slots are generated only for the session's exam
  days: dates from `firstDay` to `lastDay`, on the allowed weekdays (default Monday–Saturday, as in
  the official schedules), minus non-teaching days from the session input and those of the academic
  calendar (#47), which `ExamService` adds to every session. Days outside the grid can therefore never be chosen.
* Default start times are **09:00, 11:00 and 13:00**, the hours of the official schedules. Start times are configurable per session.
* An exam lasts its `durationHours` academic hours (default 2, the shortest time between two official exams in one room) and must end by
  20:00. Two exams overlap when they are on the same date and their time ranges intersect.

### Weekly classes on exam days (#902)

Part-time exams fall in the term. The exam solver still does not plan classes: a solved weekly timetable is turned into
facts with a date and clock times (`WeeklyClasses`), and the rules E17 (room, hard) and E18 (examiner, soft) join them. The
exam gives way, the class never moves. The facts exist only for the exam days, so a session outside the term is planned as
before. Examiners are plain text, so they are matched to teachers by name (`ExaminerNames`); this can fail, so E18 is
soft and the examiners who were not matched are listed.

A run takes the weekly timetable published last (`PublishedTimetables`, #903) and stores what it used of it (see Storage).

### Starting from an earlier schedule (#950)

A run can start from the stored places of an earlier schedule of the same session (`ExamPlacements.startFrom`), as a weekly
re-solve does (R15). An exam keeps two things. Its **start** exists only when the old place is still allowed; the soft rule E19
(`exam-keep-placement`) charges for leaving it. Its **old place** is kept also when it is closed by now, so the number of moved
exams includes those that had to move. Two other ways were measured or rejected:

* Starting at the old places without a rule moves almost every exam (416 of 438, #948), because a move costs nothing.
* Pinning the other exams moves only the needed ones, but then no exam can give way to a freed one, also when that would
  break fewer rules. With E19 a move stays possible and has a price.

### Input format

One JSON document per session, `ExamSessionInput` (example:
[`data/synthetic/exam-session-regular.json`](../../data/synthetic/exam-session-regular.json)):
`session` settings, `exams[]`, `teacherPreferences[]` and optional `nonExamDays[]`. Groups use the
weekly identity (specialty, course, language, group; subgroup omitted means the whole group).
The exam list is explicit because the perfokarta export says nothing about assessment forms. The official
schedules in `data/umo/exams/exams.json` list every exam and can be turned into this format. A
helper proposes one exam per discipline **and whole group** with a full-time lecture in a stored dataset
(`GET /api/datasets/{datasetId}/exam-proposal`, `ExamProposals`, #883), which staff then edit; the solver input
stays the explicit list. The OpenAPI contract for
this document is part of #37.

A resit session is a separate `ExamSchedule` with its own input: only the exams that need a resit,
usually with fewer students and a smaller minimum gap. For full-time students the university gives each teacher one
time for all their resits, so such a session has one entry per teacher and no groups.
Part-time students sit the regular exam and its resit in one session, so one input may also hold
both: an exam with `kind: RESIT` and `resitOf: <regular id>` must come on a later day than its
regular exam (rule E16). `OfficialExams` turns the published schedules into these three inputs.

### Sharing the solver

* **Two named solvers** in Quarkus: `quarkus.timefold.solver."timetable".solver-config-xml` and
  `quarkus.timefold.solver."exams".solver-config-xml`. Each XML names its own solution, entity and
  constraint provider class; services inject `@Named("timetable")` or `@Named("exams")`
  `SolverManager`. Both share the time limit setting and phase layout.
* **Constraints as Strategies** ([ADR 0008](0008-constraints-as-strategies.md)): exam rules
  implement the same `PlanningConstraint` interface, marked for the exam solver, and are collected
  by `ExamConstraintProvider`.
* **Rules and configuration**: exam rules get ids prefixed `exam-` and are configured under the same
  `timetable.constraints.<id>.level|weight` keys (`ConstraintConfig`), with the defaults listed in
  the [exam spec](../specs/exams/exam-planning.md). The score type is `HardSoftScore`, as for the
  weekly timetable.
* **Explanation**: `ExamExplainer` turns the exam score analysis into `ExamViolation`s (rule, level,
  count, score, example exams; hard first, the reward E12 for met preferred times last, so that the entries add up to the
  score, #951), the same format as the weekly `ViolationExplainer`
  (Q002). Making `ViolationExplainer` generic was dropped: its examples describe lessons, and the
  shared part is a few lines of sorting.
* **Storage** follows [ADR 0003](0003-store-assignments-not-solutions.md): the input document as
  JSONB in `exam_session`, each run in `exam_schedule` with the solution as placements (exam id,
  date, start time, room) and the publication states of weekly timetables (V10). A solved run
  writes an `exam-planning-finished` event to the shared outbox (`exam_schedule_id` instead of
  `timetable_id`). An exam moved by hand is saved into the same placements, raises the column
  `version` (V21) and writes such an event again (#868).
  The optional JSONB column `weekly_timetable` (V26, #903) keeps the weekly timetable the run was planned around
  (`UsedTimetable`): id, name of the import, time of publication, each class once with its dates, and the unchecked
  examiners. Without it the score of a published schedule would change with the next published timetable. There is no
  foreign key, so it stays readable without the timetable; NULL means a run from before the column. Lists do not read it.
  A run started from another schedule keeps it in `source_exam_schedule_id` (set to NULL when that one is deleted) and, once
  solved, the number of moved exams in `moved_count` (V27, #951). Its score is stored without the points of E19, unlike the
  weekly score, which contains those of R15: the stored placements do not know the start, so a score with them would differ
  from the sum of the explanation and jump at the first move by hand.

* **Speed**: which exams share students depends on no planning variable, so `ExamStreams.groupPairs` finds these pairs once per
  run with `ConstraintFactory.precompute` (#902, measured in [Q006](../quality/Q006-exam-solver-quality.md)).

### Consequences

* Good: weekly constraints and tests are untouched; exam rules are small and tested on their own
  with `ConstraintVerifier` on `ExamSchedule`.
* Good: one configuration file and one explanation format for both kinds of plan (F3, F15).
* Bad: moving from the default solver to named solvers changes the injection points of
  `TimetableService`; this is done in #34 together with the first exam solver.
* Bad: an exam needs one room. A stream larger than the biggest suitable room is split into
  several sittings in the input; the rule `exam-sittings-together` keeps them at the same slot.
* Neutral: the first version of this decision assumed that no real exam data exists. The official schedules were
  found on 2026-12-25 and the defaults now follow them. What is still unknown is in the
  [open questions](../open-questions.md).
