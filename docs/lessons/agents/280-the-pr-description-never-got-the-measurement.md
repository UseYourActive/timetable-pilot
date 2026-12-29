---
date: 2026-12-28
---
# The PR description never got the measurement (#280 review)

A criterion asked for step times "in the PR description". Two runs put them into the result `summary`, but the orchestrator writes the summary into the body only when it opens the PR (`tools/orchestrator/finish.mjs`, `openPr`); for an open PR it replaces just the criteria table. The body kept its first text, and its proof cell claimed a table that was not there.
**Rule:** what must appear in an open PR's description goes into the proof of its criterion (the cell is one line: no pipes or line breaks needed), and a proof never claims text it cannot see in `gh pr view --json body`.
