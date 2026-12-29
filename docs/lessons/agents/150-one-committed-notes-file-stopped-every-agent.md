---
date: 2026-12-26
---
# One committed notes file stopped every agent (2026-12-26, [#150](https://github.com/UseYourActive/timetable-pilot/pull/150))

#148 committed `.agent/progress.md`. Git then refused to switch branches, so each run crashed before its agent started, and was started again at once: more than 900 times in four hours.
**Rule:** never use `git add -f`, and never commit `.agent/` or `.control/`. Whatever restarts work needs a growing pause and an alarm. Prevented by `branch.test.mjs` and `crash.test.mjs`.
