---
date: 2026-12-26
---
# The improvement loop never ran, and looked green (2026-12-26)

Improver, idea agent, docs-keeper and the weekly test-writer were started as `github-actions[bot]`, which the agent step refuses. The run still ended green, so nobody noticed.
**Rule:** start agents with the token of the App. A crashed run ends red (`finish.mjs`). After adding a role, look at its first run record. A crashed role counts as not run: the pulse tries it again after an hour (`pulse.mjs`).
