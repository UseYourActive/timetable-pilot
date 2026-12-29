# The server

How the online version is installed and kept running (#170, ADR 0017).

## Installation
Paste `deploy/cloud-init.yaml` as user data when the Ubuntu server is created, with `TIMETABLE_DOMAIN` set to a name
whose DNS record points at it. Only ports 22, 80 and 443 have to be open in the provider's firewall.
The installation log is `/var/log/timetable-install.log`; the passwords and the first administrator are in
`/etc/timetable/timetable.env` (root only).

Caddy publishes 80 and 443 on every address, IPv4 and IPv6. `TIMETABLE_LISTEN` (and a second address in
`TIMETABLE_LISTEN_2`, only together with the first) limit it to those addresses; both are empty by default and are
written into `timetable.env` at the installation. Only the CI test sets them (`127.0.0.1` and the host address),
because a GitHub runner may hold `127.0.0.2:443`, which stops a publish on every address (#416).

## Updates and backups
- `timetable-update.timer`, at most 56 minutes apart (50 min + 5 min random delay + 1 min accuracy): newest release, dump, start, HTTPS health check, return to the old release on failure
  (`journalctl -u timetable-update`). A failed tag is written to `/opt/timetable/failed` and not tried again.
- `timetable-backup.timer`, daily 03:30 UTC: dumps in `/var/backups/timetable`; restoring is in [restore.md](restore.md).

## Origin and contents of a release (#333)
`release.yml` signs every image it publishes (`server`, `export`, `auth`, `client`) with a proof of origin
(`actions/attest-build-provenance`, bound to the digest of the image, not to its tag) and attaches a list of its
contents in SPDX (`sbom-<image>.spdx.json`, made by Syft from the amd64 variant) to the GitHub release. The tag
`latest` moves only after all four proofs and lists exist; if one fails, the release stops and the servers keep
the previous version. They also have to be public, see the next section. Only the publishing job has the rights `id-token: write` and `attestations: write`.

To check an image (needs the GitHub CLI and read access to the packages):

```sh
gh attestation verify oci://ghcr.io/useyouractive/timetable-pilot/server:<version> -R UseYourActive/timetable-pilot
```

It prints `Verification succeeded!` for an image of a release and exits with 1 for any other image, for example
`gh attestation verify oci://docker.io/library/alpine:3.20 -R UseYourActive/timetable-pilot` (`HTTP 404`: no
proof of this repository for that digest). Whether a new hole concerns us: download the lists with
`gh release download <version> -p 'sbom-*.spdx.json'` and search them for the package, or run
`grype sbom:sbom-server.spdx.json`.

Both jobs of `release.yml` start with Harden-Runner in audit mode (#334, [ADR 0019](../decisions/0019-harden-runner.md)).
After a release, compare the hosts it recorded with the table of addresses in ADR 0019 and report any other host as a
security finding. Read them from the log (`gh run view <id> --log`, lines `domain resolved` and `endpoint called`); the
job summary may say that there were no connections although there were.

### When Harden-Runner blocks a host of a release (#430)
In audit mode, which `release.yml` uses today, only hosts on StepSecurity's global block list are blocked. Such a host is
a security finding: do not work around it. With `egress-policy: block`, every host missing from `allowed-endpoints` is.

- **Which host:** `gh run view <id> --log | grep -E 'domain not allowed|domain resolution blocked|ip address dropped'`.
  `domain not allowed` is a host missing from the list, `domain resolution blocked` one on the global block list, and
  `ip address dropped` a call to an address that was not allowed. The lines are in the output of Harden-Runner's post step.
- **Is it ours:** look for the host in the table of ADR 0019. If no step explains it, keep the block and report a
  security finding.
- **Back to audit:** in `release.yml`, set `with: { egress-policy: audit }` in the Harden-Runner step of the job and remove
  its `allowed-endpoints`; change the test in `tools/github/workflows.test.mjs` and ADR 0019 in the same PR.
- **Release again:** after the merge the owner starts `release.yml` on `main` ("Run workflow"; the agents' token may not).
  "Re-run failed jobs" does not help, because it uses the workflow file of the old commit. As long as the GitHub release
  does not exist, the new run builds the same version again.

## When the images of a release are not public (#516)
The servers and everybody who follows `README.md` pull the images without an account. So before `latest` moves,
`release.yml` asks `ghcr.io` for all four without credentials (step "Check that everybody can pull the images",
`tools/release/public-images.mjs`). When it fails, there is no GitHub release yet and the servers keep the previous
version. The log of the step says what to do:

- **`not public`**: the owner of the packages opens the settings page printed for each image, chooses
  "Change visibility" under "Danger Zone", then "Public", and confirms with the name of the package. **This cannot be
  undone:** a public package cannot be made private again. Then choose "Re-run failed jobs" on the run of `release.yml`; it builds
  the images again and finishes the release. Each package needs this only once, not for every release.
- **`no answer`**: `ghcr.io` did not answer three times. Leave the visibility alone and choose "Re-run failed jobs" later.

To ask by hand: `node tools/release/public-images.mjs ghcr.io/useyouractive/timetable-pilot <version>`. A version that
was never published is reported as `not public` too, because `ghcr.io` does not tell strangers the difference.

## Alerts
With the Compose profile `monitoring`, Prometheus evaluates the alert rules of `monitoring/prometheus/rules`
(#317): a service down, many errors, slow answers, planning that fails or takes too long, export events that wait,
many failed logins, little disk or memory. What each means and what to do is in [alerts.md](alerts.md);
`node tools/monitoring/alert-status.mjs` prints the names of the firing alerts as JSON. The alerts are not sent
anywhere yet; turning them into tickets is #319.

## Monitoring on the server (#318)
The installation starts Prometheus, Loki, Tempo, the collector, Grafana, node-exporter and the two database exporters beside the application (the
profile `monitoring` of `compose.yaml`, with the settings of `deploy/compose.server.yaml`). `deploy/lib.sh` adds the
profile (as `COMPOSE_PROFILES`) to every `docker compose` call unless

- `TIMETABLE_MONITORING=0` is in `/etc/timetable/timetable.env` (the switch; set it in the cloud-init file to start
  without monitoring), or
- the machine has less memory than `TIMETABLE_MONITORING_MIN_MB` (written limit **3500 MB**, so a 4 GB machine keeps
  it and a 2 GB one leaves it out: the application needs up to 1.5 GB, the monitoring at most its limits of 1.4 GB,
  the system and Docker about 0.5 GB).

The update log says which: `with monitoring` or `without monitoring: <reason>`. Switching it off takes effect with the
next update, `sudo TIMETABLE_FORCE=1 /opt/timetable/current/deploy/update.sh "$(cat /opt/timetable/version)"`, which
removes all containers of the profile first (`remove_monitoring` in `deploy/lib.sh` reads the services from the Compose
files, so a service added to the profile later is included) and keeps their volumes. Updates and returns to the old version keep it running. Settings added after a server
was installed (`GRAFANA_ADMIN_PASSWORD`, `STATISTICS_PASSWORD`, `TIMETABLE_MONITORING`, `TIMETABLE_MONITORING_MIN_MB`) are written into
`timetable.env` by the next update.

**Nothing of it is public.** Caddy forwards only to the client, Grafana listens on `127.0.0.1:3000` of the server, and
Prometheus, Loki, Tempo, the collector and node-exporter on no port of the machine. To open Grafana from the author's computer:

```sh
ssh -L 3000:127.0.0.1:3000 ubuntu@<server>     # then http://localhost:3000, user admin
sudo grep GRAFANA_ADMIN_PASSWORD /etc/timetable/timetable.env   # on the server: the generated password
```

**The machine** is measured by node-exporter: disk (`node_filesystem_avail_bytes`), memory
(`node_memory_MemAvailable_bytes`), processor (`node_cpu_seconds_total`), and the age of the last backup:
`deploy/backup.sh` writes `timetable_backup_last_success_timestamp_seconds` into
`/var/lib/timetable/metrics/backup.prom` after every dump, so `time() - timetable_backup_last_success_timestamp_seconds`
in Grafana's Explore gives the age in seconds. Prometheus scrapes it through `monitoring/prometheus/server/node.yml`,
which only the server mounts.

**The databases and Keycloak** (#316) are on the dashboard *Timetable: databases and login*. The exporters use the database user
`statistics` with `STATISTICS_PASSWORD`, who can read no table. An update started by the scripts of a release before #316
does not know this password yet: the panels then stay empty until the next update or
`sudo TIMETABLE_FORCE=1 /opt/timetable/current/deploy/update.sh "$(cat /opt/timetable/version)"`.

**Written storage limits**, checked by `server-install.yml`:

| Volume | Limit | How it is kept |
| --- | --- | --- |
| `prometheus-data` | 512 MiB | `--storage.tsdb.retention.size=512MB`, which Prometheus reads as 512 MiB (WAL included) and 15 days: the oldest blocks are deleted |
| `loki-data` | 1 GB | 7 days of retention, and at most 1.5 KB/s of log lines on average (burst 2 MB): 7 × 86 400 s × 1.5 KB ≈ 0.9 GB; lines above the rate are refused |
| `tempo-data` | 1 GB | 3 days of retention, and at most 3 KB/s of spans on average (burst 2 MB): 3 × 86 400 s × 3 KB ≈ 0.8 GB, the rest is room for blocks being compacted; spans above the rate are refused. It stays almost empty unless `TRACING_OFF=false` is in `timetable.env` |
| `grafana-data` | 200 MB | no content of its own: dashboards and data sources come from the files; 56 MB after the first start |

The limit of Tempo was tried on 2026-12-28 with `telemetrygen` (40 s of spans, far above the rate): it took 2.06 MB, which
is the burst and the rate, refused 128 996 spans as `rate_limited`, and its volume held 1.9 MB. The workflow fails for a
volume of the monitoring that has no limit in this table.

**Memory limits:** Grafana 384 MB, Prometheus 256 MB, Tempo 256 MB, Loki 192 MB, collector 128 MB, node-exporter 48 MB,
the two database exporters 48 MB each (1360 MB, 1.4 GB in all; `statistics-user` has 64 MB for its second of work).

## Server size
Measured on the agent workspace (4 cores, x86) on the stack of `compose.server.yaml` installed by `deploy/install.sh`,
2026-12-26: the sample `data/ai-sit.json` (251 weekly classes, 364 lessons) imported through `https://localhost/api/datasets`
as the first administrator and planned for 60 s, with `docker stats --no-stream` every 2 s.

| Container | Idle after start | Peak while planning |
| --- | --- | --- |
| keycloak | 488 MiB | 490 MiB |
| server | 291 MiB | 365 MiB |
| export | 172 MiB | 205 MiB |
| auth | 118 MiB | 119 MiB |
| keycloak-db | 52 MiB | 53 MiB |
| db | 47 MiB | 50 MiB |
| proxy | 13 MiB | 13 MiB |
| client | 5 MiB | 5 MiB |
| **sum** | **1.19 GB** | **1.30 GB** |

**Needed server size:** 2 GB of memory is the least that works, without room for the operating system and Docker
to spare. Use **4 GB or more**, 1 to 2 CPU cores and 20 GB of disk (images about 2 GB, dumps a few MB each).
On Oracle Cloud Always Free this is an Ampere A1 machine with 1 OCPU and 6 GB, well within its free limit
(4 OCPU, 24 GB). The memory limits in `compose.server.yaml` (server 2 GB, Keycloak 768 MB) leave room for larger data.

### Docker's own log files (#474)
What a container writes to the console, Docker keeps in `/var/lib/docker/containers/<id>/<id>-json.log`. `deploy/install.sh`
limits it in `/etc/docker/daemon.json` to 3 files of 10 MB (`max-size`, `max-file`), so 30 MB for each container and
about 0.5 GB of the 20 GB of disk for all 17 containers, the monitoring included. Older lines are deleted.
Other keys of an existing `daemon.json` stay; the driver has to stay `json-file`, because the collector reads these files.
If the file is not valid JSON, the installation stops and leaves it as it is. A container gets the limits when it is created.
To look at it on the server: `sudo du -sh /var/lib/docker/containers`.

### With and without monitoring (#318)
The steps of `server-install.yml` run on the agent workspace (4 cores, 16 GB, x86), 2026-12-28, both stacks installed
by `deploy/install.sh` and measured right after the example (weekly timetable and exam schedule) was planned:

| Container | With monitoring | Without monitoring | Limit of the monitoring |
| --- | --- | --- | --- |
| server | 503 MiB | 510 MiB | |
| keycloak | 518 MiB | 488 MiB | |
| export | 217 MiB | 217 MiB | |
| auth | 144 MiB | 140 MiB | |
| keycloak-db | 53 MiB | 52 MiB | |
| db | 43 MiB | 43 MiB | |
| proxy | 15 MiB | 14 MiB | |
| client | 5 MiB | 5 MiB | |
| grafana | 223 MiB | - | 384 MB |
| collector | 85 MiB | - | 128 MB |
| loki | 48 MiB | - | 192 MB |
| prometheus | 46 MiB | - | 256 MB |
| tempo | 26 MiB | - | 256 MB |
| node-exporter | 8 MiB | - | 48 MB |
| **sum** | **1935 MiB** | **1470 MiB** | **1264 MB** |

The server holds more after planning than the measurement of 2026-12-26 (the JVM keeps its heap after solving), and
its share changes from run to run; the monitoring itself is 436 MiB. So the monitoring takes about 0.4 GB, and Tempo
more once tracing is on, which a 4 GB machine has to spare and a 2 GB machine does not: below
3500 MB it is left out. `server-install.yml` measures both on every run (steps "Memory with monitoring" and "Memory
without monitoring", in the job summary, with `.github/scripts/memory-in-use.sh`).

To measure again on the server: `docker stats --no-stream` while a run started in the client is solving.

## Fallback: the owner's computer behind a free tunnel
If no free server is available, run the same images on the owner's computer for the defence, as described in
ADR 0017: `docker compose -f compose.yaml up -d --wait` with own passwords in `.env`, then
`cloudflared tunnel --url http://localhost:8088`. The printed `https://<random>.trycloudflare.com` address lasts
while the command runs and changes on every start.

## The example to try (#353, #407)
The owner allows publishing the sample of `data/` there, with made-up students only (questions P3 and D1 in
[open-questions.md](../open-questions.md)). `deploy/install.sh` therefore runs `deploy/sample.sh` once, after the
first start: as the first administrator, through the public API (`https://<domain>/auth/login`, then `/api/...`),
it imports `data/ai-sit.json` (251 weekly classes) as the dataset "Пример: ai-sit.json", plans it for 60 s,
publishes the timetable, imports the made-up students of `data/synthetic/students.csv` and writes
`TIMETABLE_EXAMPLE_NUMBERS` (four of their numbers) into `/etc/timetable/timetable.env`. The client container
serves them as `/example.json`, and the start page shows them in a note that the timetable and the students are
examples; a click on a number puts it into the search field.

Then (#407) it imports the synthetic regular session `data/synthetic/exam-session-regular.json` (11 exams of
Софтуерни и интернет технологии, 25 January to 12 February 2027) as the exam session "Пример: изпитна сесия",
plans it with the exam solver and publishes the exam schedule, so the public tab "Изпити" shows it without a login.
It is published when the status is `SOLVED`, even if not fully feasible; the log names its score and the exams
without a place.

- **Leave it out:** `TIMETABLE_SAMPLE=0` in the cloud-init file (or in `timetable.env` before the installation)
  and the server starts empty.
- **Once only:** `/opt/timetable/sample` notes how far it got (`dataset=`, `timetable=`, `published=yes`,
  `students=yes`, `exam_session=`, `exam_schedule=`, `exam_published=yes`, `done=yes`). Updates and restarts never run it; a second start stops at `done=yes`, and on a
  server that already holds a dataset it did not import it changes nothing. A run that stopped half way goes on
  with its own dataset and exam session instead of importing a second one.
- **A server that finished the example before #407** has `done=yes` and gets no exam schedule by an update. To add
  it, remove the line `done=yes` from `/opt/timetable/sample` and run `sudo /opt/timetable/current/deploy/sample.sh`:
  the recorded steps are skipped and only the exam session is imported, planned and published.
- **When planning fails** the installation still ends; the log names what is missing, such as
  `the example is not complete: dataset … is imported, but planning did not start, so no timetable is published`,
  and how to try again: `sudo /opt/timetable/current/deploy/sample.sh`. The exam part says so likewise, for example
  `the example is not complete: exam session … is imported, but exam planning did not start, so no exam schedule is
  published`; the weekly timetable stays published.
- **Remove the note** once real data is published: delete the `TIMETABLE_EXAMPLE_NUMBERS` line and run
  `sudo TIMETABLE_FORCE=1 /opt/timetable/current/deploy/update.sh "$(cat /opt/timetable/version)"`.
- **Planning time:** `TIMETABLE_SAMPLE_SECONDS` (weekly timetable, default 60), `TIMETABLE_SAMPLE_EXAM_SECONDS`
  (exam schedule, default 60, from 1 to 3600) and `TIMETABLE_SAMPLE_WAIT` (checks 5 s apart, default 120, for each
  of the two) in the environment of the command.

`server-install.yml` tests all of this on every change to `deploy/`, the sample, the students or the exam session.
