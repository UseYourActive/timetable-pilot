---
date: 2026-12-29
---
# Two pushes of one run met at the same second (2026-12-29, [#821](https://github.com/UseYourActive/timetable-pilot/issues/821))

The model ended four minutes after its start, just when `checkpoint.sh` made its second push. The last step of `agent.yml` pushed the same commit; GitHub refused it with "cannot lock ref" and the run ended red, although its work was there. It had happened in seven runs since 2026-12-26, always taken for a crash of its own.
**Rule:** two processes that write to the same branch share one lock: every push of an agent run goes through `push.sh` (`push.test.mjs` checks it).
