---
date: 2026-12-28
---
# The repair of a red main waited for the PRs that waited for it (2026-12-28)

From 11:28 to 15:00 UTC nothing landed in a train. One line of a change failed the SonarQube gate, which reads such files only on `main`. Its repair ticket (#601) came after three hours and then could not start: as many approved PRs waited to be merged as agents may work, and they waited for a green `main`.
**Rule:** the repair of a red `main` starts before everything else and waits for no limit (`MAIN_REPAIR` in `decide.mjs`). When something stops all others, check that its own way out does not wait for them.
