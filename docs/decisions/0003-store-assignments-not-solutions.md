---
status: accepted
date: 2026-12-13
decision-makers: pilot team
---

# Store the import as-is and solutions as assignments

## Context and Problem Statement

Runs, imports and results must survive restarts (twelve-factor VI) and be explainable later.

## Decision Outcome

* `dataset.source` keeps the uploaded export as JSONB; lessons are derived from it on demand,
  deterministically, with stable ids (perfokarta id + row index).
* `timetable.solution` keeps only the assignments (lesson id, day, start hour, room).
  Viewing or explaining a run rebuilds the problem from the dataset and applies them.
* While a run solves, its best solution is held in memory; runs left as SOLVING by a restart
  are marked FAILED at startup.

### Consequences

* Good: no duplicate copies of the domain model in the database; changing derived data (for
  example the room catalog) is visible in old runs, with unknown assignments skipped.
* Bad: a run in progress cannot be resumed after a restart.
* A class moved by hand (#28) rewrites the stored assignments of a draft and raises the
  `version` column of `timetable` (migration `V8`); the score is recalculated from the
  assignments, so nothing else is stored.
