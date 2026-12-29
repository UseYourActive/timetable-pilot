---
date: 2026-12-25
---
# A schedule that never ran (2026-12-25, [#129](https://github.com/UseYourActive/timetable-pilot/pull/129))

The agents stopped at the limit of the plan, and nothing woke them, because no `schedule:` trigger of this repository had ever been started by GitHub.
**Rule:** do not rely on `schedule:`. Add regular work to `REGULAR` in `tools/orchestrator/pulse.mjs`. Before saying that something runs on its own, look at a run that started on its own.
