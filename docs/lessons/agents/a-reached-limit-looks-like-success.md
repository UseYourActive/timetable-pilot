---
date: 2026-12-25
---
# A reached limit looks like success (2026-12-25)

When the plan has no tokens left, the model step ends within a second and the workflow is green.
**Rule:** judge a run by its record on the branch `agent-runs` (`out-of-tokens`, `unfinished`, `done`), not by its colour.
