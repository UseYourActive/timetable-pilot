---
status: accepted
date: 2026-12-27
decision-makers: Alex Orozov
---

# Monitoring: Prometheus, Loki, Tempo, an OpenTelemetry collector and Grafana in our own containers

## Context and Problem Statement

The server offers its numbers at `/q/metrics` (Micrometer with the Prometheus registry), and every container
answers a health check. Nothing collects the numbers, so nobody can say how the application behaved an hour ago,
and chapter 5 of the thesis needs measured values (epic #309). The epic adds metrics, logs, traces and alerts in
several tickets; this record fixes the whole stack once, so that each ticket follows it. Ticket #311 builds the
first part: Prometheus and Grafana.

## Decision Drivers

* Free without end, no account and no card (epic #309, ADR 0017).
* Runs on a laptop and on the small server of ADR 0017; every container has a memory limit and the whole
  monitoring can be left out.
* Open source with a licence that allows running it for a university without asking.
* Configured by files in Git, so a new installation needs no clicks.
* What Quarkus supports directly: Micrometer with Prometheus, OpenTelemetry for traces and logs.

## Considered Options

* **Own containers: Prometheus, Loki, Tempo, an OpenTelemetry collector and Grafana** (each its own image)
* `grafana/otel-lgtm`, one image with all of them (what Quarkus Dev Services start in development)
* Grafana Cloud free plan (hosted)
* Elastic stack (Elasticsearch, Logstash or Beats, Kibana)
* Jaeger for traces with Prometheus and Grafana
* Netdata or Zabbix

## Decision Outcome

Chosen option: **own containers**, in the Compose profile `monitoring`, off by default. One image per tool keeps
each memory limit, version and update separate, and the server (#318) can take only the parts it can afford.

| Part | Image (pinned) | Task | Licence | Ticket |
| --- | --- | --- | --- | --- |
| Prometheus | `prom/prometheus:v3.17.0` | collects the numbers of the services every 15 s, keeps them 15 days (at most 1 GB) | Apache 2.0 | #311 |
| Grafana | `grafana/grafana:13.4.1` | dashboards over all sources; data sources and the dashboards of `monitoring/grafana/dashboards` provisioned from `monitoring/grafana/provisioning` | AGPL 3.0 | #311, #313 |
| Loki | `grafana/loki:3.5.0` | logs of the services with one request number, kept 7 days, ingestion limited | AGPL 3.0 | #314 |
| Tempo | `grafana/tempo:2.8.1` | traces of a request through server, export, auth and database; 3 days on the volume `tempo-data`, 256 MB; spans only with `TRACING_OFF=false` | AGPL 3.0 | #315 |
| OpenTelemetry collector | `otel/opentelemetry-collector-contrib:0.128.0` | reads the JSON log lines of the services from the Docker log files and forwards them to Loki; receives traces over OTLP for Tempo (#315) | Apache 2.0 | #314, #315 |
| postgres_exporter, twice | `prometheuscommunity/postgres-exporter:v0.21.1` | size, connections and slowest queries of both databases, with a user who can read no table | Apache 2.0 | #316 |

The versions of Loki, Tempo and the collector are pinned by their tickets. AGPL applies to changes of Grafana,
Loki and Tempo themselves; running the unchanged images, as here, asks nothing of the application.

### Measured memory

Measured on 2026-12-27 on the whole stack started with `docker compose --profile monitoring up -d --wait`
(Linux, Docker 29.4, scraping the server every 15 s), read with
`docker stats --no-stream` and the cgroup's `memory.peak`, one and three minutes after the start:

| Container | In use | Peak since start | Limit (`mem_limit`) |
| --- | --- | --- | --- |
| prometheus | 38 MiB to 40 MiB | 44 MiB | 256 MiB |
| grafana | 182 MiB to 246 MiB | 275 MiB | 512 MiB |

For comparison, the rest of the stack at the same time: Keycloak 606 MiB, server 299 MiB, export 229 MiB,
auth 157 MiB, the two PostgreSQL 53 MiB and 39 MiB, client 5 MiB. The monitoring of #311 thus adds about
220 MiB to 290 MiB. Prometheus grows with the number of series; #312 and #316 add series and measure again.
The limit of Grafana was first 256 MiB; its peak at start reached it, so it is 512 MiB.

Measured on 2026-12-28 for #314 with `docker compose --profile monitoring up -d --wait loki collector`,
`docker stats --no-stream` after the first lines were searched: Loki 60 MiB (peak 64 MiB) of 256 MiB,
the collector 67 MiB of 128 MiB (its `memory_limiter` stops taking lines at 100 MiB).

Measured on 2026-12-29 for #316 with `docker stats --no-stream` after planning the sample: each exporter 8 MiB of 48 MiB,
Prometheus 54 MiB, Keycloak 592 MiB with its metrics on. Prometheus keeps about 200 of their 2600 series.

### How it is set up

* `compose.yaml` has the services `prometheus` and `grafana` with `profiles: [monitoring]`, pinned images,
  named volumes (`prometheus-data`, `grafana-data`), health checks and memory limits. Without the profile
  Compose starts exactly the containers it started before.
* Prometheus scrapes `server:8080/q/metrics`, and since #312 also `export:8080` and `auth:8080`, over the internal Docker network (`monitoring/prometheus/prometheus.yml`).
  It needs no port of the server on this computer.
* Grafana's data source Prometheus (uid `prometheus`) comes from
  `monitoring/grafana/provisioning/datasources/prometheus.yaml` and cannot be edited in the UI.
* Prometheus (9090) and Grafana (3000) publish their ports on `127.0.0.1` only. Sign-up and anonymous access
  are off, and Grafana sends no usage reports and checks for no updates.
* The Grafana administrator's password is not in `compose.yaml`. `compose.override.yaml` (local development
  only) sets it to `${GRAFANA_ADMIN_PASSWORD:-admin}`, marked there as a local default. The server (#318)
  sets it as `${GRAFANA_ADMIN_PASSWORD:?}` from its generated environment file, like every other password (ADR 0017).
  There (#318) only Grafana keeps `127.0.0.1:3000`, opened through an SSH tunnel; Prometheus publishes no port, Tempo
  takes at most 3 KB/s of spans so that 3 days stay below 1 GB, and
  the server adds node-exporter for disk, memory, processor and the age of the last backup (`docs/operations/server.md`).
* Logs (#314): the services write JSON lines to the console (`quarkus.log.console.json`, field `service`, the
  request number in `mdc.requestId`). The collector reads them from the Docker log files
  (`monitoring/collector/collector.yaml`, read-only, so the default `json-file` logging driver is required),
  drops every other line and sends them to Loki over OTLP: `service.name` becomes the label `service_name`,
  the number the structured metadata `requestId`. Loki (`monitoring/loki/loki.yaml`) keeps 7 days and limits
  the ingestion; it publishes no port, only Grafana reads it (data source uid `loki`).
* The request number has one implementation for all three services, the plain library `timetable-requests`
  (`RequestNumber`, `RequestNumberFilter`; `META-INF/beans.xml` lets Quarkus install the filter): three copies
  would drift apart and failed the duplication limit of the quality gate.
* Alerts (#317): Prometheus loads `monitoring/prometheus/rules/timetable.rules.yml` (mounted read-only at
  `/etc/prometheus/rules`). Each rule has a severity, a waiting time and a `runbook_url` to its heading in
  `docs/operations/alerts.md`; `timetable.test.yml` holds `promtool` unit tests with invented numbers, one in which
  each rule fires and one in which it stays quiet. The CI job `alerts` runs `promtool check config` and
  `promtool test rules` in the pinned Prometheus image when `monitoring/prometheus/` or the workflow changes. No
  Alertmanager yet: nothing is sent; `tools/monitoring/alert-status.mjs` gives the names of the firing alerts only.
  The server publishes `disk_free_bytes` and `disk_total_bytes` of its root for the disk alert.
* Databases and login (#316): `COMPOSE_PROFILES=monitoring` instead of the option `--profile` starts the profile, because
  `db` (`pg_stat_statements`) and `keycloak` (`KC_METRICS_ENABLED`) need a setting at their start, and Compose shows only
  the variable to them. Rejected: loading both always (the application would change without the profile) and a second
  Compose file (another command to remember). The one-shot `statistics-user` creates the user of the exporters in the
  maintenance database `postgres`; an extension in the timetable database would be part of every backup.
  Details: [metrics](../architecture/08-concepts.md#metrics).
* The `monitoring` job of CI (#432; before it, the end of `container`) starts the profile after the stack and runs `scripts/smoke.ps1 -Monitoring`:
  every container healthy, `up{job="server"} == 1`, and the data source answering.

### Consequences

* Good: one command, `COMPOSE_PROFILES=monitoring node tools/e2e/stack.mjs`, starts the application with its monitoring.
* Good: free, no account, every part replaceable on its own; the same files serve the laptop and the server.
* Good: `/q/metrics` stays inside the Docker network for Prometheus; closing it for visitors is #312.
* Bad: seven more containers (and one that ends after its work) when the whole stack is complete, each with a pinned version to update.
* Bad: Grafana is the largest part of the monitoring (about 250 MiB); on the smallest server it may be left out.

## Pros and Cons of the Options

### `grafana/otel-lgtm`, one image

* Good: one container, already used by Quarkus Dev Services in development.
* Bad: meant for development and tests by its makers; one memory limit and one version for five tools, no
  separate retention, and it is not built for keeping data.

### Grafana Cloud free plan

* Good: nothing to run, generous free limits.
* Bad: needs an account, data leaves our servers, the free limits can change; excluded by the epic.

### Elastic stack

* Good: strong full-text search in logs.
* Bad: Elasticsearch alone wants 1 GB to 2 GB of memory; too large for the server of ADR 0017. Its licence changed
  twice (SSPL and Elastic Licence, later AGPL as a third choice).

### Jaeger with Prometheus and Grafana

* Good: mature trace viewer.
* Bad: one more UI next to Grafana; Tempo shows traces in the same Grafana and links them to logs and metrics.

### Netdata or Zabbix

* Good: host and container numbers without configuration.
* Bad: no traces, no request logs, and their own UI; the application's Micrometer numbers fit Prometheus.

## More Information

Ticket #311, epic #309. [Quarkus: observability](https://quarkus.io/guides/observability),
[Quarkus: Grafana, Loki, Tempo and Prometheus in development](https://quarkus.io/guides/observability-devservices-lgtm).
