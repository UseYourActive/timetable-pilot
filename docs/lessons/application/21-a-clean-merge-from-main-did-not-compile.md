---
date: 2026-12-26
---
# A clean merge from main did not compile (#21)

The branch added a constructor argument to `DatasetService`; main had meanwhile added a test subclass that called the old constructor. Git merged both without a conflict, and backend, container and mutation all failed at test compilation.
**Rule:** after merging main into a branch that changes a constructor, run `node tools/workspace/check.mjs` (or test-compile) before committing the merge.
On #114 (2026-12-27) main brought new operations in `openapi.yaml`; `check.mjs` compiled `timetable-app` against the `timetable-api` jar that setup had installed before the merge and reported "method does not override" for code that was fine, because the contract is not a changed file of the branch. After a merge that touches `timetable-api`, run `./mvnw -B -ntp -q -o -Pfast -pl timetable-api install -DskipTests` before `check.mjs`.
