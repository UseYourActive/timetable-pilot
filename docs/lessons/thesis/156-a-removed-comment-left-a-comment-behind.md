---
date: 2026-12-26
---
# A removed comment left a comment behind ([#156](https://github.com/UseYourActive/timetable-pilot/issues/156), found by CodeQL)

`replace(/<!--[\s\S]*?--!?>/g, …)` kept a comment that is never closed, so `<!--` and its text stayed in the template check.
**Rule:** remove comments by scanning the text once from left to right (`stripComments` in `tools/thesis/check.mjs`); a comment without an end runs to the end of the text. Test that no `<!--` is left.
