---
date: 2026-12-29
---
# Every merge of main by a builder asked all reviewers again ([#816](https://github.com/UseYourActive/timetable-pilot/issues/816))

Reviews carried over only merges made by GitHub. From 2026-12-28 to the next morning about 60 reviews repeated an approval after a builder had only merged `main` (up to 16 M tokens).
The first solution compared too loosely: a file above 1 MB comes back empty, bytes that are not UTF-8 all become the same character, and counted lines do not show that a rule moved.
The second had a merge of its own: with equal lines in a file it accepted conflicts in code and a rule under another heading.
**Rule:** a check that asks for a review again looks at what changed in the PR, not whether the commit is new. A check that skips a review compares mode and blob of every file, and treats what is incomplete, unreadable or failed as changed. What git merges, git itself decides. `merge-reviews.test.mjs` tests each of these cases.
