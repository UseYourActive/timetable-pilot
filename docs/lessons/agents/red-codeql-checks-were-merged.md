---
date: 2026-12-26
---
# Red CodeQL checks were merged (2026-12-26)

CodeQL had marked #124, #125 and #130 as failed, but the merge looked only at `ci-ok` and the gate guard, and nobody read the page with the alerts.
**Rule:** a check that nothing waits for protects nothing. New checks go into `gateState` in `decide.mjs`, and findings on `main` need something that turns them into tickets. A ticket alone is not enough: #154, #155 and #156 were passed by other work, because the scheduler preferred agents of different kinds. One security ticket now goes first within its priority.
