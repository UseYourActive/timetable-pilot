---
date: 2026-12-29
---
# A change of a rule made a stored test case of the thesis false ([#528](https://github.com/UseYourActive/timetable-pilot/issues/528), found in review)

R13 counts differently, so the benchmark of the sample gives other scores and one hard point at seed 1. Q001 said so, but ТС-01 in 5.3 and section 5.4 still claimed 0 hard at every seed.
**Rule:** when a change of a rule, weight or move alters the benchmark scores, run the benchmark twice into `thesis/data/5-benchmark-sample-*.json`, and correct ТС-01, 5.4, 5.5 and 6 in the same PR. `tools/thesis/results.test.mjs` checks that ТС-01 agrees with the stored runs; it cannot see that the runs are old.
