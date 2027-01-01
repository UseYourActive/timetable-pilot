---
date: 2027-01-01
---
# A listener of Quarkus loaded the classes again for every test of the mutation tests ([#1014](https://github.com/UseYourActive/timetable-pilot/issues/1014))

All mutation shards got slower, and the class lists looked like the cause. Stack samples (`jstack`) of the test JVMs showed the class loader of `quarkus-junit` instead, started for every single test, although PIT runs no Quarkus test. `prod.mode.tests=true` switches it off; `tools/github/workflows.test.mjs` checks that it stays.
**Rule:** when a job is slow, sample what its processes do before you move work between jobs. After a change of PIT's options compare the status of every fault in `mutations.xml`, not only the score: a fault that became `TIMED_OUT` counts as detected without a test that notices it.
