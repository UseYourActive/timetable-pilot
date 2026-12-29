---
date: 2026-12-28
---
# A comment right after a paragraph was printed ([#361](https://github.com/UseYourActive/timetable-pilot/issues/361), found in the PDF)

The parser skipped a comment only where a block began, so `<!-- /requirements:withdrawn -->` directly below the last line of 3.1 became part of that paragraph.
**Rule:** a line that starts with `<!--` ends a paragraph and a list item (`tools/thesis/sections.mjs`), and the check fails on any `<!--` left in printed text. Test a comment after a paragraph, a list and a table without an empty line between.
