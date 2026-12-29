---
date: 2026-12-28
---
# A hidden comment of anybody could have stopped a hand-over (#322 review)

The orchestrator read its own marks (`<!-- handed-over: … -->`) from every comment of a ticket. The repository is public and the keys can be guessed, so a stranger could have planted a mark that nobody sees, and the circle would never have reached the ticket writer.
**Rule:** a script that reads its state back from marked comments accepts only those of its own account, and only where it writes the mark itself. Test it with the same mark from another user.
