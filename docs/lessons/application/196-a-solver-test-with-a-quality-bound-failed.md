---
date: 2026-12-27
---
# A solver test with a quality bound failed when it ran concurrently (2026-12-27, #196)

`ReSolveTest.without_changes_solving_again_moves_almost_nothing` ran with `@Execution(CONCURRENT)` next to the Quarkus tests. Its first solve has only 3 s, and under that CPU load it stopped short of its best, so the second solve improved it and moved 3 of 30 classes where at most 1 is allowed (run 52083901760).
**Rule:** run a solver test concurrently only when its asserts hold for any feasible result (feasibility, pinned places). A test that bounds how good a time-limited solve gets stays serial; never loosen the bound instead.
