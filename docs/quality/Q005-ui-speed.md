---
status: accepted
date: 2026-12-25
characteristic: Performance efficiency
---

# Timetable view speed

| Part | Scenario |
| --- | --- |
| Source | Staff member |
| Stimulus | Opens the whole university's timetables |
| Artifact | Web client |
| Environment | 182 sheets, desktop browser |
| Response | The first sheets are visible and the page responds |
| Measure | First 10 sheets within 2 s after the data arrives |

## Status

Rendering all 182 sheets took about 1 s in tests (2026-12-13); no automated check yet.

`frontend/src/components/LessonEditor.test.tsx` renders ten editable sheets with a class in every hour (650 classes) and holds one of them; both must stay under 2 s (#31).
