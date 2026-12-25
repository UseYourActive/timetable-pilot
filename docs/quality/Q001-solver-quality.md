---
status: accepted
date: 2026-12-25
characteristic: Functional suitability, performance efficiency
---

# Solver quality

| Part | Scenario |
| --- | --- |
| Source | Staff member |
| Stimulus | Starts generation |
| Artifact | Planning module |
| Environment | Sample department data, 60 s limit |
| Response | A complete timetable |
| Measure | 0 hard violations. Whole university: fewer hard violations than the previous release at the same time limit |

## Status

Sample: 0 hard after 60 s (2026-12-13). Whole university: -51 hard after 5 minutes (2026-12-13), of which 30 come from groups whose official load is above 30 hours a week.

One class per constraint (#17, 2026-12-25), sample, `SampleSolveRun`: at a fixed budget of 3,000,000 score calculations before and after both reach 0hard/-102soft (same search path), in 197 s / 189 s before and 200 s / 192 s after. At 60 s: before 0hard/-212, -222, -220 soft; after -258, -228, -238 soft. The 60 s runs vary by machine load; the first "after" run shared the CPU with a formatter.
