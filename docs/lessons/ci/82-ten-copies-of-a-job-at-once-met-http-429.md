---
date: 2026-12-28
---
# Ten copies of a job at once met HTTP 429, not a test failure (#82, runs 52240522655 and 52242186870)

To show "ten green in a row", the e2e job ran as a matrix of ten attempts on one commit. With all ten at once (and again with `max-parallel: 4`) one attempt failed in "Build the modules" on HTTP 429 from Maven Central for a Quarkus deployment pom; its tests never ran. With `max-parallel: 2` (run 52244400118) all ten passed, 3 min 2 s to 4 min 24 s each.
**Rule:** a temporary repeat matrix of a job that builds with Maven runs with `fail-fast: false` and `max-parallel: 2`, and is reverted only after every attempt has finished (a new push cancels the run).
