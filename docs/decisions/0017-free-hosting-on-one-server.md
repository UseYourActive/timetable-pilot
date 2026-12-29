---
status: proposed
date: 2026-12-26
decision-makers: Alex Orozov
---

# Free hosting on one small Linux server that updates itself

## Context and Problem Statement

The application runs only on a developer machine (#168). For the defence and for the university it has to be
reachable at a public address, nobody should have to maintain the server by hand, and the owner accepts only
hosting that is free without a time limit: no paid server, no trial credit, no student offer (#170).
The whole system is seven containers of `compose.yaml` (two PostgreSQL, Keycloak, server, export, auth, client).

## Decision Drivers

* Free without end, and impossible to turn into a bill.
* Enough memory for Keycloak, two databases and the solver at the same time.
* Releases arrive without anyone logging in, and GitHub holds no key to the server.
* Moving to another server is one pasted text, because free offers change or end.

## Considered Options

* Oracle Cloud Always Free, Ampere A1 (ARM)
* Oracle Cloud Always Free, AMD micro instance (x86)
* Google Cloud free tier e2-micro
* AWS, Azure and similar free tiers (12 months or credit)
* Platform services with a free plan (Render, Fly.io, Koyeb and the like)
* The owner's computer behind a free tunnel

## Decision Outcome

Chosen option: **Oracle Cloud Always Free, Ampere A1**, installed by `deploy/cloud-init.yaml`, with **the owner's
computer behind a free tunnel** as the fallback for the defence. The installation needs only Ubuntu with
systemd and outbound HTTPS, so any other small server works the same way.

| Offer | Memory | Time limit | Verdict |
| --- | --- | --- | --- |
| Oracle A1 (ARM) | up to 24 GB over up to 4 OCPU in the free tier | none ("Always Free") | first choice |
| Oracle AMD micro | 1 GB | none | too small for Keycloak and the solver |
| Google e2-micro | 1 GB | none | too small |
| AWS, Azure free tiers | 1 GB | 12 months or credit | excluded by the owner |
| PaaS free plans | 256 MB to 512 MB per service, sleep when idle, no long CPU jobs | varies | too small, several services |

The limits are those published on the providers' own free-tier pages; #171 reads them again on the day the server
is created and records any change in `docs/open-questions.md`.

### How it is installed and kept up to date

* `deploy/compose.server.yaml` is read on top of `compose.yaml` (never with `compose.override.yaml`). Caddy is the
  only container with ports, 80 and 443, and gets the certificate of `TIMETABLE_DOMAIN` from Let's Encrypt itself.
  No database, Keycloak or service port is published, so the Keycloak console is not reachable from outside.
  Keycloak's issuer is `http://keycloak:8080`: the browser talks only to the auth service (ADR 0010).
  Caddy drops an X-Forwarded-For the visitor sends and sets its own; the client's nginx believes it only from the
  Docker network (`REAL_IP_FROM`), so the failed-login limit of the auth service still counts per visitor and one
  visitor cannot lock every login out.
* Every password is `${VAR:?}`: a missing one stops Compose before anything starts. `deploy/install.sh` creates
  them once with `openssl rand` in `/etc/timetable/timetable.env` (root only), writes the realm with the two client
  secrets and one first administrator, and imports no development user.
* `timetable-update.timer` runs `deploy/update.sh` 50 minutes after its last start, with up to 5 minutes of random
  delay and 1 minute of accuracy, so two checks are at most 56 minutes apart and a release arrives within an hour. It reads the newest release from the public GitHub
  API, fetches `compose.yaml`, `deploy/` and the realm of that tag, pulls the images, dumps both databases, starts
  the new version, restarts the client (its nginx keeps the addresses it found at its own start) and checks
  `https://<domain>/q/health/ready`, the start page and one address each of the server and the auth service
  through the proxy (#605). When the check
  fails it stops the new version, restores both databases from the dumps and starts the previous release.
  GitHub needs no key to the server; the server only reads public data.
* `timetable-backup.timer` dumps both databases every day at 03:30 UTC into `/var/backups/timetable`, kept 14 days.
  Restoring is `deploy/restore.sh`, described in [docs/operations/restore.md](../operations/restore.md).
* `release.yml` publishes every image for `linux/amd64` and `linux/arm64` under one tag, with a proof of origin per
  image and a list of its contents on the release; `latest` moves only after both exist (#333, `docs/operations/server.md`).

### Migrations only go forward

Flyway never runs a migration backwards, and Keycloak migrates its own database on an upgrade. A return to the old
version therefore restores both databases from the dumps taken right before the update, so the old server and the old
Keycloak find the schema they know. What was changed between the dump and the return is lost; with a failed health
check nobody could change anything in that time.

### Weak points of free servers and what follows

* **No machine available** ("out of capacity" for A1 in a region): try again later or another availability domain;
  meanwhile the fallback below.
* **Reclaimed when idle**: Oracle may stop Always Free instances that stay idle for a week. The hourly update, the
  daily backup and the outside check of #172 keep the machine in use; a reclaimed machine is recreated with the same
  cloud-init and the newest backup (`docs/operations/restore.md`), which is why backups are also copied off the server.
* **Account refused**: Oracle checks a card at sign-up and may refuse it. Then any other permanently free Linux
  server, or the fallback.
* **Nothing turns into a bill**: the account stays a free-tier account (no upgrade to "Pay As You Go"), so resources
  outside the free limits cannot be created at all.

### Fallback for the defence: the owner's computer behind a free tunnel

On the owner's computer: `docker compose -f compose.yaml up -d --wait` (no override file, own passwords in `.env`),
then `cloudflared tunnel --url http://localhost:8088`. The quick tunnel needs no account and prints a public
`https://<random>.trycloudflare.com` address that lasts while the command runs. The address changes on every start,
so it is the plan for the day of the defence only, not for the university.

### Server size

Measured while the sample timetable (251 weekly classes) is planned; the numbers and the
command are in [docs/operations/server.md](../operations/server.md): about 1.3 GB for the whole stack at peak, so
at least 2 GB and better 4 GB of memory. The memory limits in `compose.server.yaml` follow from them.

Since #318 the monitoring (Prometheus, Loki, Tempo, collector, Grafana, node-exporter) runs on the server too, measured at
about 0.4 GB, with limits of 1.4 GB in all (since #316 with two database exporters) and bounded storage (Prometheus 512 MB, Loki 1 GB, Tempo 1 GB, Grafana
200 MB). It starts only with `TIMETABLE_MONITORING=1` (the default) and at least 3500 MB of memory, so on a 2 GB
machine the solver keeps the memory. Nothing of it is public: Grafana listens on `127.0.0.1:3000` and is opened through
an SSH tunnel. The numbers are in [docs/operations/server.md](../operations/server.md).

Docker's own log files are limited to 3 files of 10 MB per container (#474), in `/etc/docker/daemon.json` and not in a
`logging:` section of each Compose service: one place covers every container, also a service added later or a container
started by hand.

### Sample data

Visitors see published timetables without an account (ADR 0010). Whether the sample of `data/` may be published on
a public server was a question for the owner (P3 in `docs/open-questions.md`). The owner allowed it on 2026-12-28 with
made-up students (D1), so since #353 the installation runs `deploy/sample.sh` once: through the public API as the first
administrator it imports, plans and publishes the sample and imports the students of `data/synthetic/students.csv`
(numbers starting with 9921, no names), and the start page says that both are examples. Since #407 it also plans
and publishes the exam schedule of the synthetic session `data/synthetic/exam-session-regular.json`. It never runs again and leaves
a server with data of its own alone; `TIMETABLE_SAMPLE=0` leaves it out, so the server starts empty
(`docs/operations/server.md`).

### Consequences

* Good: one pasted text installs the whole system on any Ubuntu server; releases arrive by themselves.
* Good: no credentials of the server in GitHub, no default password on the server.
* Bad: one machine, no redundancy; an outage lasts until #172 notices it and somebody recreates the server.
* Bad: a return to the old version loses the minutes between the dump and the return.

## More Information

Ticket #170, epic #168; the server itself is #171, the outside check #172.
