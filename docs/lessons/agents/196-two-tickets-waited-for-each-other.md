---
date: 2026-12-27
---
# Two tickets waited for each other (#196 and #280, 2026-12-27)

#196 was rejected eleven times for the total time of the checks, although its own jobs were fast enough: the rest belonged to #280. #280 could not start, because the PR of #196 changed the same files. Every review said "not blocked, #280 can still land".
**Rule:** a criterion that needs another open ticket is `blocked`. A ticket answers only for what its own change can reach.
The rule alone did not help: each agent sees only its own ticket, and the reviews kept saying the same thing in other words and numbers.
**Rule:** the orchestrator finds such circles and repeated rejections itself and hands them to the ticket writer (`tools/orchestrator/circles.mjs`, "Tickets that wait for each other" in `docs/agents/README.md`). Compare what rejections say without their numbers and commands; those change with every run even when the reason stays.
