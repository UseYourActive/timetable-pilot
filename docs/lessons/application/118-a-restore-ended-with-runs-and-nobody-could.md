---
date: 2026-12-28
---
# A restore ended with "runs" and nobody could log in (2026-12-28, #118)

`deploy/restore.sh` stops `server` and `auth`; on the next `up` the two containers can swap addresses. Compose does not recreate them, so `restart: true` does not restart the client, and its nginx keeps the old addresses: `/auth/login` and `/api` answered 404. The health check of `update.sh` passed, because the auth service answers `/q/health/ready` too.
**Rule:** after stopping and starting `server` or `auth`, restart the client and check a login, not only a health address that more than one service answers.
Since #605 `deploy/update.sh` restarts the client itself after every `up`, and its health check asks one address of each service that the other answers with 404.
