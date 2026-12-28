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
