---
date: 2026-12-27
---
# Importing a script of the orchestrator ran it against GitHub (#216)

`node -e "import('./finish.mjs')"`, meant as a syntax check, ran the whole script with the token of the workspace: it tried to save a run record and to change labels of the ticket. Only the read-only token stopped it.
**Rule:** check the syntax of `prepare.mjs`, `finish.mjs` or `run.mjs` with `node --check`, and test their logic through the pure modules they import (`decide.mjs`, `run-result.mjs`, `design.mjs`).
