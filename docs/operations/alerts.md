# Alerts

What to do when an alert of the monitoring fires (#317). The rules are in
`monitoring/prometheus/rules/timetable.rules.yml`, their tests with invented numbers in `timetable.test.yml` next to
it; Prometheus of the Compose profile `monitoring` loads them at start. Each rule links to its heading here.

- **critical**: users cannot work; act at once.
- **warning**: they still can, but it gets worse; act the same day.
- **Waiting time** (`for`): how long the condition must hold before the alert fires; shorter blips stay quiet.

## Seeing the alerts

- Prometheus: `http://localhost:9090/alerts` (only from this computer).
- The internal status, the names of the firing alerts only, for example `{"alerts":["ExportServiceDown"]}`:
  `node tools/monitoring/alert-status.mjs` (`--prometheus <URL>`, `--out <file>`). It never contains an address,
  a user or a number of the system, so it can be passed on, for example to a ticket (#319). Pending alerts,
  still within their waiting time, are not in it.

## Testing the rules

```sh
docker run --rm -v "$PWD/monitoring/prometheus/rules:/rules:ro" -w /rules --entrypoint promtool \
  prom/prometheus:v3.17.0 check rules timetable.rules.yml
docker run --rm -v "$PWD/monitoring/prometheus/rules:/rules:ro" -w /rules --entrypoint promtool \
  prom/prometheus:v3.17.0 test rules timetable.test.yml
```

CI runs both in the job `alerts` when a file under `monitoring/` changes; `tools/monitoring/alerts.test.mjs`
(job `tools`) checks that every rule has a severity, a waiting time, this instruction, and one test in which it
fires and one in which it stays quiet. A new rule needs all of them.

## The rules

### ServerDown
Severity: **critical**. Waiting time: 1 minute. `up{job="server"} == 0`: Prometheus cannot read `/q/metrics` of the planning server.

1. `docker compose ps server` and `docker compose logs --tail 200 server`: did it stop, restart, or run out of memory (`OOMKilled` in `docker inspect`)?
2. Is the database healthy (`docker compose ps db`)? The server does not start without it.
3. Start it again: `docker compose up -d --wait server`. On the server, `journalctl -u timetable-update` shows whether an update returned to the old release.

### ExportServiceDown
Severity: **critical**. Waiting time: 1 minute. The export service does not answer; finished runs wait in the outbox and get no HTML or iCal files, nothing is lost.

1. `docker compose logs --tail 200 export`; look for a database or token error at start.
2. `docker compose up -d --wait export`. The waiting events are exported after the start; `ExportEventsWaiting` may fire meanwhile and ends by itself.

### AuthServiceDown
Severity: **critical**. Waiting time: 1 minute. Nobody can log in; published timetables can still be read.

1. `docker compose logs --tail 200 auth` and `docker compose ps keycloak`: the service needs Keycloak at start.
2. `docker compose up -d --wait auth`.

### ManyServerErrors
Severity: **warning**. Waiting time: 5 minutes. More than 5 % of the answers of one service (label `job`) are 5xx.

1. In Grafana, dashboard *Timetable: overview*: which endpoint answers 5xx.
2. In Loki, the lines of that service with level `ERROR`; their `requestId` connects server, export and auth.
3. A failed update or a full database is the usual cause; see `LittleDiskSpace`.

### SlowAnswers
Severity: **warning**. Waiting time: 10 minutes. The mean answer of a service takes more than 2 s (the limit of Q005); `/q/` is not counted.

1. Dashboard *Timetable: overview*: slowest endpoints. A planning run uses every core: is one running (dashboard *Timetable: planning*)?
2. `docker stats --no-stream`: is a container at its memory limit or the machine at full CPU? See `LittleMemory`.

### PlanningFails
Severity: **warning**. Waiting time: 1 minute. A planning run (label `kind`: timetable or exams) ended with an error in the last 15 minutes; the alert ends 15 minutes after the last failure.

1. The run's status in the client shows the message; the server log has the stack trace with the same request number.
2. Usually the input: import the dataset again and read its warnings. A repeated failure on the same data is a bug: report it with the request number.

### PlanningTooLong
Severity: **warning**. Waiting time: 5 minutes. Runs end at their time limit: 60 s by default, at most the 3600 s that the contract (`openapi.yaml`) allows. The limit of the alert is that maximum plus 10 minutes of reserve, 70 minutes (4200 s), so no allowed run raises it. Fires when the mean run of the last 30 minutes took longer than that, or a run is open and no other run started for 70 minutes; with the waiting time, a run that hangs is reported after about 75 minutes.

1. Dashboard *Timetable: planning*: runs started and ended. An open run can be stopped in the client; it ends with its best result.
2. If it does not end, restart the server (`docker compose restart server`).

### ExportEventsWaiting
Severity: **warning**. Waiting time: 5 minutes. The oldest finished run has waited more than 5 minutes for its files; the poller looks every 2 s.

1. Is `ExportServiceDown` firing too? Then follow it.
2. Otherwise `docker compose logs --tail 200 export`: the error names the format. A failed export is tried again by itself, first after 10 s, then after twice as long each time (at most 1 h); its event waits meanwhile and does not hold up newer ones. Remove the cause, usually the server or Keycloak not answering.
3. After 10 failed tries (about 85 minutes) the event is marked `GIVEN_UP`, with `given up after` in the log. It no longer counts here, so the alert ends although files are missing. To export again after removing the cause, in the timetable database:
   `update outbox_event set state = 'PENDING', tries = 0, next_try_at = null where state = 'GIVEN_UP';`

### ManyFailedLogins
Severity: **warning**. Waiting time: 2 minutes. More than 20 logins failed or were blocked within 10 minutes over all users. The limit of the auth service already blocks an address after 20 failures (`timetable.auth.limit.max-per-address`).

1. Dashboard *Timetable: export and login*: failed versus blocked. Many blocked attempts mean somebody guesses passwords; the limit holds them.
2. The auth log has the outcome per attempt, never the password. Block a hostile address in the provider's firewall; tell users when a password was changed for everybody.

### LittleDiskSpace
Severity: **warning**. Waiting time: 10 minutes. Less than 10 % of the disk of Docker is free (`disk_free_bytes` of the server). When it is full the databases and Prometheus stop writing.

1. `df -h` and `docker system df`.
2. `docker image prune` removes old releases; the dumps in `/var/backups/timetable` and Prometheus (at most 1 GB) are the other large parts.

### LittleMemory
Severity: **warning**. Waiting time: 10 minutes. A service (label `job`) has used more than 90 % of its Java heap for 10 minutes.

1. Dashboard *Timetable: overview*, memory per service; `docker stats --no-stream`.
2. A planning run of the whole university needs the most. Restart the service after the run; if it repeats, raise its `mem_limit` (the measured sizes are in [server.md](server.md)).
