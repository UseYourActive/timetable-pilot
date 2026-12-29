---
date: 2026-12-28
---
# A check before a read, and one pass of a tag pattern (2026-12-28, [#346](https://github.com/UseYourActive/timetable-pilot/pull/346), [#100](https://github.com/UseYourActive/timetable-pilot/issues/100), CodeQL)

CodeQL flagged `existsSync`/`statSync` followed by `readFileSync` of the same path in `tools/ci/unreliable.mjs` and in the link checker as a file system race (js/file-system-race): the file may change between the check and the read. The link checker also removed `<…>` from headings with one `replace`, which leaves `<script>` out of `<<b>script>`.
**Rule:** do not check a path before reading it; list folders with `readdirSync(path, { withFileTypes: true })`, read, and treat a failed read as "not there". For a check alone, one `statSync(path, { throwIfNoEntry: false })`.
**Rule:** strip a pattern until the text no longer changes.
