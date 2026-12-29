---
date: 2026-12-28
---
# Text of any issue could stall the orchestrator (#401 review)

A regex that strips markup at the end of a line (``/[`*_]+$/``) tries again from every position, so its time grows with the square of the length: one line of 65,000 `*` took 4 s, three such issues over 30 s, and anybody can open an issue.
**Rule:** the orchestrator reads the text of every open issue, trusted or not. Limit the length before a `replace` or a regex with a repeated part before `$`, shorten what goes into the log and the summary, and test with a line of 65,000 characters.
