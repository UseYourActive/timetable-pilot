---
status: accepted
date: 2026-12-13
decision-makers: pilot team
---

# Local ports and Dev Services

## Decision Outcome

* The backend listens on 8095 by default (8080 and 8090 were taken on the pilot machine);
  `QUARKUS_HTTP_PORT` in `.env` overrides it. The container image listens on 8080.
* Postgres comes from Quarkus Dev Services in dev and test. Its database is named
  `timetable`, so `scripts/db.ps1` and `scripts/down.ps1` find this service's container only.
* `scripts/run.ps1` refuses to start when the ports are busy instead of attaching to
  whatever already answers there.
