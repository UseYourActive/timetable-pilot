---
date: 2026-12-29
---
# A figure label used twice sent the reader to the wrong figure (2026-12-29, #119 review)

`{#fig:coverage}` stood in 2.2 and in 5.4, so the text of 5.4.7 named figure 2.8 for the chart below it, and the build reported 0 errors.
**Rule:** the thesis check now fails on a label that is used twice. Facts kept in two data files (the module of a requirement in `4.5-realisation.json` and `test-cases.json`) need a test that compares them.
