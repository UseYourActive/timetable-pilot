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
* Docker Compose (`compose.yaml`) runs the whole system with each module in its own container.
  Only the client is published on the host, on 8088 (`CLIENT_PORT`); it serves the built app and
  forwards `/api` and `/q` to the server, so the browser sees one origin. Server and export
  service listen on 8080 inside the Compose network. Postgres is a container of the stack with
  its data in the named volume `db-data`, so it survives `docker compose down`.
