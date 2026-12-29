---
date: 2026-12-26
---
# A SonarQube criterion needs a PR that only `done: true` opens ([#134](https://github.com/UseYourActive/timetable-pilot/issues/134))

The criterion "the SonarQube tools show none of them on the PR" cannot be checked before the PR exists, and `finish.mjs` opens the PR only after `done: true`. Branches are not analysed on their own, only PRs and `main`.
**Rule:** once the fix and its test are done, return `done: true`. The proof is the query with the PR number, which the code reviewer runs after CI has analysed the PR.
