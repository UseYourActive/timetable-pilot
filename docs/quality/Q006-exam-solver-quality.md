---
status: accepted
date: 2026-12-25
characteristic: Functional suitability, performance efficiency
---

# Exam solver quality

| Part | Scenario |
| --- | --- |
| Source | Staff member |
| Stimulus | Starts exam generation for a session |
| Artifact | Exams module ([ADR 0012](../decisions/0012-exam-planning-model.md)) |
| Environment | Synthetic regular session `data/synthetic/exam-session-regular.json`, 30 s limit; official full-time session `data/umo/exams/exams.json` (438 sittings), 60 s limit |
| Response | A complete exam schedule |
| Measure | Every exam placed and 0 hard violations; the fixed exam keeps its slot. The official session has no fewer days between exams than the published schedule |

## Status

Met (#34). Checked in CI by `ExamServiceTest` and `OfficialExamSessionSolveTest` (tag `solve`); measured
with the manual run `OfficialExamSessionRun` on one machine, default gaps and weights:

| Input | Exams | Limit | Score | Days apart for a group's exams (0, 1, … 7+) |
| --- | --- | --- | --- | --- |
| Synthetic regular session | 11 | 30 s | 0hard/-25soft, fixed exam kept | — |
| Official full-time regular (4 days) | 438 sittings | 60 s | 0hard/-340soft | 0, 0, 0, 0, 41, 64, 72, 390 |
| Official full-time resits, per teacher | 198 | 20 s | 0hard/0soft | — |
| Official part-time, regular and resit in one plan | 536 + 536 | 60 s | 0hard/-24soft | 0, 3, 0, 0, 0, 0, 196, 4633 |

The published full-time schedule has 1.4% of group pairs under 4 days and two on one day; the solver
has none. The three 1-day pairs of the part-time plan are two resits (resit gap 1).

Equal joiners first in `TeacherConflict` and `SittingsTogether` (#526, 2026-12-28): official part-time
session, 60 s, both sides at the same time on one machine: 0hard/-24soft before and after, with the same
days apart. The rules did not change; the speed is in [Q001](Q001-solver-quality.md).

## Exams next to the weekly classes (E17, E18, #902)

2026-12-30. Official part-time session (536 regular exams and 536 resits), public holidays closed (`PublicHolidays`), next to
the official timetable of `data/umo/zimen-export.json` (`OfficialTimetable`), 60 s. 4 CPUs (AMD EPYC 7763, 2 cores with 2
threads each), Java 21, server stopped, both sides at the same time, each on its own core. The exams that meet a class are
counted from the schedule and not from the rules, so the counter is the same for both sides.

| | Both rules off | Both rules on |
| --- | --- | --- |
| Exams placed | 1072 of 1072 | 1072 of 1072 |
| Exams on a weekday in the term (weeks 1 to 15) | 432 | 394 |
| Exams in a room with a weekly class | 71 | **0** |
| Exams during a lecture of an examiner | 13 | 0 |
| Score | 0hard/-177soft | 0hard/-208soft |
| Days apart for a group's exams (0, 1, … 7+) | 0, 24, 0, 0, 0, 0, 206, 4602 | 0, 34, 0, 0, 0, 0, 197, 4601 |

With the rules on, the soft score is 31 points worse: the exams give way to the classes, so ten more pairs of exams of one
group are only a day apart (E13). E17 and E18 cost nothing in either score: on the left they are off, on the right nothing
breaks them. The number of teacher clashes is what this run gave, not a goal.

- **Examiners found:** 125 of 176 (71%). The other 51 fit no teacher of that file; none fits several. Their classes are not
  known, so an exam can still meet one. The file has 167 named teachers, some with only a last name.
- **Only lectures count for examiners.** The sheets do not name a teacher for many labs and seminars; a script gave
  those to teachers of the same subject (`data/umo/README.md`), so a clash with such a lab says nothing about the real person.
  Rooms are the printed ones, so all kinds of classes count for E17. In the application all kinds count for both rules.

**Speed.** Before a change to `ExamStreams.groupPairs`, the same run with the rules on ended after 60 s with -2hard/-880soft and the
one with the rules off with 0hard/-786soft: every move compared the exam with all others to find shared students, and the first placement took
about 32 s. The pairs are now found once per run (`ConstraintFactory.precompute`): about 25,900 instead of 3,300
moves per second, and 0 hard after about 10 s. The rules E2, E3 and E13 mean the same. The other official sessions, 60 s, after the change:

| Input | Score | Days apart (0, 1, … 7+) |
| --- | --- | --- |
| Official full-time regular | 0hard/-150soft (-340 in the table above, on another machine) | 0, 0, 0, 0, 10, 55, 109, 393 |
| Official part-time, no holidays, no weekly classes | 0hard/-24soft, as before | 0, 3, 0, 0, 0, 0, 196, 4633 |

Repeat with `cd timetable-app; java -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*"
bg.tuvarna.timetable.exams.control.OfficialExamSessionRun 60 part-time-weekly`, and `part-time-weekly-off` for the left column.

## A closed day: starting from the old schedule (E19, #950)

2026-12-30. Official full-time regular session (438 sittings), 25 s for every run, seeds 0, 1 and 2. The session is solved,
20.01.2027 is closed, and it is solved again: fresh, and from the places of the first schedule with E19 at several weights.
4 CPUs (AMD EPYC 9V74, 2 cores with 2 threads each), Java 21, server stopped, one run after the other with nothing else running.

**Goal:** 0 hard, every exam placed, at most 30 exams with another date or hour for each seed, and a median soft score without the
points of E19 that is no worse than that of the fresh runs. **Weight 2 is the smallest that meets it.**

Each cell: soft score without the points of E19 / exams with another date or hour. Every run had 0 hard and 438 of 438 exams placed. The limit is
a time and not a number of steps, so a repeated run can differ; a batch solves the first schedule anew.

| Batch | New run | Seed 0 | Seed 1 | Seed 2 | Median soft | Most exams moved in time | Goal |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | Fresh | -158 / 425 | -161 / 424 | -166 / 428 | -161 | 428 | |
| A | E19, weight 1 | -164 / 19 | -148 / 25 | -155 / 31 | -155 | 31 | no, one exam too many |
| A | E19, weight 3 | -167 / 18 | -165 / 10 | -168 / 22 | -167 | 22 | no, soft score |
| A | E19, weights 5, 10 and 20 (the same) | -167 / 18 | -165 / 10 | -168 / 22 | -167 | 22 | no, soft score |
| B | Fresh | -158 / 425 | -164 / 419 | -166 / 418 | -164 | 425 | |
| B | E19, weight 1 | -164 / 19 | -148 / 25 | -168 / 20 | -164 | 25 | yes |
| B | **E19, weight 2** | -164 / 19 | -148 / 18 | -170 / 19 | -164 | 19 | yes, soft score equal |
| C | Fresh | -160 / 427 | -164 / 419 | -170 / 422 | -164 | 427 | |
| C | **E19, weight 2** | -164 / 19 | -148 / 18 | -155 / 28 | -155 | 28 | yes |

- **On the closed day** were 18, 10 and 22 exams (seeds 0, 1 and 2; 19 for seed 2 in batch B). These always have to move.
- **From weight 3** only the exams of the closed day move: no other move saves enough, so the score stays worse than a fresh one.
- **Weight 1** moves a few exams more for the same gain, and once broke the limit of 30.
- The soft score varies more between seeds than between a fresh run and weight 2, so the result is "not worse", not "better".
- `moved` (date, hour or room) was the same as the number in the table, except in batch A, seed 2, weight 1: 33 instead of 31.

**Fresh runs are unchanged.** E19 matches nothing in them. The same session, 25 s, default seed, once each: 0hard/-164soft with the code
before E19 and 0hard/-165soft with it.

Repeat with `cd timetable-app; java -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*"
bg.tuvarna.timetable.exams.control.OfficialExamSessionRun 25 closed-day 0 1,2,3,5,10,20` (limit in seconds, mode, seed, weights of
E19), and again for the seeds 1 and 2. Without weights it uses the default one.
