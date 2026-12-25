# Idea #86: Score the official timetable with our own rules and compare it with the generated one

## Problem
The thesis cannot yet say whether the generator is better than the planning office's manual work, only that it reaches some score. The data to answer that is already on disk but nothing uses it: every row of `data/umo/zimen-export.json` has `_official` (day, start hour, hours, room as printed), and `data/umo/README.md` says the importer ignores it. Q001 only measures hard violations against the previous release (-51 hard for the whole university). Nothing runs `TimetableConstraintProvider` on the human-made timetable, so no one knows how many teachers' gaps (R13), lecture-only days (R7), 6-hour overruns (R6) or room clashes the official sheets have.

## Idea
Add a 'baseline' run type. When an export has `_official` data, the importer can also build a fixed solution from it: each lesson is pinned to its printed day, period and room, or left unassigned when the slot cannot be mapped. The solver's score director scores it without solving, and the result is stored and explained like any other run (score, ViolationExplainer). The Timetables page shows the official run next to a generated run in one comparison table: rows are rules (R6, R7, R8, R10, R13 …), with columns for official, generated and difference, plus total teacher gaps and total student-group gaps in hours. The same numbers go into a QDR or `docs/quality/Q001` as the thesis's main evaluation.

## Benefit
A number for the thesis defence, for example 'the official timetable has N group gaps and M teacher gaps, the generated one has X and Y'. Sheets that clash with our rules also show where the rules or the data are wrong (for example R6 at 30 hours, see #21). We would see it working when a baseline run exists for zimen-export and Q001 gets a 'vs official' row.

## Effort
Backend: build a fixed solution from `_official` in `datasets/control` or `planning/control`, and add score-only evaluation in TimetableService (Timefold SolutionManager.analyze). Contract: a run kind or flag, and a comparison endpoint. Frontend: one comparison table. Docs: a QDR or an update to Q001. About 2–3 tickets: baseline scoring with tests, the comparison API and UI, and the thesis measurement write-up.
