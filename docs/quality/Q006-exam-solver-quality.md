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

Not measured yet: the exam solver is built in #34 (`ExamServiceTest.synthetic_session_has_no_hard_violations`).
