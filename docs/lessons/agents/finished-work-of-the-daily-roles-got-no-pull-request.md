---
date: 2026-12-29
---
# Finished work of the daily roles got no pull request, and the run was green (2026-12-29)

The prompt asked every builder for the criteria of its ticket. The improver (2026-12-27, 2026-12-28) and the release manager (2026-12-28) have no ticket, so they listed "Finished when" of their role. `finish.mjs` found no such criterion, refused the work and wrote the reason only into the log.
**Rule:** a new condition in `finish.mjs` is also tried for a run without a ticket (`finish.test.mjs` runs both). After a daily role says `done`, look for its PR, not for its run record.
