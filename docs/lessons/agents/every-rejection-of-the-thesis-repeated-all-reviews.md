---
date: 2026-12-31
---
# Every rejection of the thesis repeated all the other reviews (2026-12-31, found in the run records)

All reviewers of a PR started at the same time. In the run records from 2026-12-24 on, 72 of 150 review rounds that had the thesis reviewer and another one ended with a rejection of the thesis. The correction is a new commit, so 131 finished reviews of the others counted for nothing ($94 of $1,974).
Two changes of the builders' playbook had not lowered the rejections: 11 of 26 first thesis reviews, then 16 of 25, then 5 of 5.
**Rule:** when one check rejects far more often than the others, run it first and the others after it; do not only ask for fewer mistakes. Keep every check required on the newest commit. `reviewsNow` in `tools/orchestrator/decide.mjs` does this for the thesis reviewer.
