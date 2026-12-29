---
date: 2026-12-28
---
# The Lessons page was cut off and the build stayed green (2026-12-28, [#604](https://github.com/UseYourActive/timetable-pilot/issues/604))

VitePress makes a Vue template of every page, and Vue evaluates `{{ … }}` in inline code too. An expression of GitHub Actions in this file threw an error there; Vue only logs that in production, so the page ended at that line and the build exited with 0.
**Rule:** a build that logs an error must fail. `{{ … }}` is safe in inline code and code blocks, never in normal text. Prevented by `v-pre` on inline code (`site/links.mjs`, tested by `tools/docs/site-links.test.mjs`) and by `throwUnhandledErrorInProduction` in `site/.vitepress/theme/index.ts`, which ends the build in the `docs` job.
