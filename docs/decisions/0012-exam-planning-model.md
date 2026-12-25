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
| Input | perfokarta export | session settings + exam list (no real data exists yet) |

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

New BCE component `bg.tuvarna.timetable.exams` (planned, built by #34, #36, #37, #39):

| Kind | Class | Content |
| --- | --- | --- |
| Planning solution | `ExamSchedule` | session, slots, rooms, groups, teachers, exams, `ConstraintWeightOverrides`, `HardSoftScore` |
| Planning entity | `Exam` | one sitting: discipline, groups, examiners, students, form, duration, room type; variables `slot` and `room` |
| Problem fact | `ExamSession` | kind (`REGULAR`, `RESIT`), study form, first and last date, exam days, start times, minimum gap |
| Problem fact | `ExamSlot` | date + start time (+ derived end) |
| Problem fact | `ExamPreference` | teacher, dates or weekdays, time window, `PREFERRED` / `UNWANTED` / `UNAVAILABLE` |
| Shared facts | `Room`, `StudentGroup`, `Teacher` | from `planning.entity`, unchanged |

### Time grid

* An exam slot is a **calendar date × start time**. Slots are generated only for the session's exam
  days: dates from `firstDay` to `lastDay`, on the allowed weekdays (default Monday–Friday, Saturday
  allowed for part-time), minus non-teaching days from the session input (and from the academic
  calendar, #47, once it exists). Days outside the grid can therefore never be chosen.
* Default start times are **08:00 and 13:30**: a morning and an afternoon sitting, with the lunch
  break of the weekly grid kept free. Start times are configurable per session.
* An exam lasts its `durationHours` academic hours (default 3, i.e. 2 h 45 min with two 15-minute breaks) and must end by
  20:00. Two exams overlap when they are on the same date and their time ranges intersect.

### Input format

One JSON document per session, `ExamSessionInput` (example:
[`data/synthetic/exam-session-regular.json`](../../data/synthetic/exam-session-regular.json)):
`session` settings, `exams[]`, `teacherPreferences[]` and optional `nonExamDays[]`. Groups use the
weekly identity (specialty, course, language, group; subgroup omitted means the whole group).
The exam list is explicit because the perfokarta export says nothing about assessment forms. The
generator ticket may add a helper that proposes one exam per discipline with a lecture in a stored
dataset, which staff then edit; the solver input stays the explicit list. The OpenAPI contract for
this document is part of #37.

A resit session is a separate `ExamSchedule` with its own input: only the exams that need a resit,
usually with fewer students and a smaller minimum gap.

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
* **Explanation**: `ViolationExplainer` is made generic over the solution type so exam runs report
  rule, level, score and example exams (Q002).
* **Storage** follows [ADR 0003](0003-store-assignments-not-solutions.md): the input document as
  JSONB, the solution as assignments (exam id, date, start time, room).

### Consequences

* Good: weekly constraints and tests are untouched; exam rules are small and tested on their own
  with `ConstraintVerifier` on `ExamSchedule`.
* Good: one configuration file and one explanation format for both kinds of plan (F3, F15).
* Bad: moving from the default solver to named solvers changes the injection points of
  `TimetableService`; this is done in #34 together with the first exam solver.
* Bad: an exam needs one room. A stream larger than the biggest suitable room is split into
  several sittings in the input; the rule `exam-sittings-together` keeps them at the same slot.
* Neutral: no real exam data exists; rules and defaults are assumptions until the product owner
  confirms them, and the synthetic example is marked as such.
