# 8. Cross-cutting concepts

The concepts that every module follows. The [Containers](https://useyouractive.github.io/timetable-pilot/c4/#/view/containers/) view shows where they apply.

```mermaid
flowchart LR
  boundary[boundary<br/>REST resources, mappers] --> control[control<br/>services, Panache rows and repositories]
  control --> entity[entity<br/>records, planning entities]
  boundary --> entity
```

| Concept | How | Where it is checked | Decision |
| --- | --- | --- | --- |
| Layers (BCE) | `boundary → control → entity` in every component; JPA rows (`*Row`) and repositories only in `control` | `ArchitectureTest` (ArchUnit) in `timetable-app`, `timetable-export`, `timetable-auth` | [ADR 0007](../decisions/0007-hibernate-panache.md) |
| Contract first | `openapi.yaml` generates the JAX-RS interfaces, the DTOs and `frontend/src/api/schema.d.ts`; `auth.yaml` for the authentication service | Build fails when a resource does not match; CI checks the generated client | [ADR 0004](../decisions/0004-frontend-stack.md) |
| Persistence | Hibernate ORM with Panache; Flyway migrations `V<n>__*.sql`; the import is stored as it came, solutions as assignments | Migration tests, [database](database.md) | [ADR 0003](../decisions/0003-store-assignments-not-solutions.md), [ADR 0007](../decisions/0007-hibernate-panache.md) |
| Lists replaced as a whole | Non-teaching days, availability, faculty numbers and settings: the transaction first takes the lock of its list (`SaveLock`, `pg_advisory_xact_lock`), then deletes and inserts. Saves that arrive together run one after the other, and the later one wins; input is checked before the lock, so a refused list changes nothing. The decisions „Не е заетост“ take a lock too, because reading and then inserting has the same problem. A new list of this kind gets its own value in `SaveLock.Saved` | `SaveLockTest`; `AcademicCalendarResourceTest`, `TeachersResourceTest`, `TeacherCommitmentsResourceTest`, `StudentsResourceTest`, `SettingsResourceTest` with two threads | [ADR 0007](../decisions/0007-hibernate-panache.md) |
| One published at a time | Publishing locks the row both drafts share (dataset or exam session), cancels the published one, then publishes; partial unique indexes (`V20`) refuse a second published row | `PublicationResourceTest`, `ExamSchedulesResourceTest` with two threads, `OnePublishedMigrationTest` | [ADR 0007](../decisions/0007-hibernate-panache.md) |
| Rules as strategies | One `PlanningConstraint` class per rule; level (`HARD`, `SOFT` or `OFF`) and weight in `application.properties` | ConstraintVerifier test per rule | [ADR 0008](../decisions/0008-constraints-as-strategies.md), [Q003](../quality/Q003-extensibility.md) |
| Events | Transactional outbox (`outbox_event`) and a CDI event in the export service; no broker | [flows](flows.md#the-planning-finished-event) | [ADR 0009](../decisions/0009-export-service-and-event.md) |
| Security | Bearer tokens of the realm `timetable`; deny by default; published timetables are public | [access](access.md), component tests | [ADR 0010](../decisions/0010-auth-service.md), [Q004](../quality/Q004-access-control.md) |
| Code scanning | CodeQL with `security-extended` for Java, TypeScript and the workflows, from `.github/codeql/codeql-config.yml`; a pull request is analysed only in the languages whose files it changes (`tools/ci/codeql-languages.mjs`), `main` in all; generated code and the planted faults of the agent evaluation are left out by path, each with its reason. Alerts on `main` become tickets (`security-tickets.mjs`): critical P0, high P1, medium P2, low P3 with at most three open | `workflows.test.mjs`, `codeql-languages.test.mjs`, `ticket-upkeep.test.mjs`; decisions per rule in [CodeQL rules](../reference/codeql-extended.md) | [agents](../agents/README.md) |
| Supply chain and workflows | Every action is pinned by a full commit with its version in a comment, and every base image of a Dockerfile by its digest after the tag (Dependabot moves both); npm packages are installed only with `npm ci` from a lock file with hashes; every workflow sets its rights at the top. The Node version of CI is set only in `.nvmrc`, which every `setup-node` step reads (`agent.yml` and `agent-eval.yml` from their copy of `main`); the `node:` image of `frontend/Dockerfile` must have the same major version, so an update changes both in one PR. In each PR the job `security` runs the dependency review against `main` (`.github/dependency-review.yml`: a new dependency with a high or critical hole, or a licence that does not fit MIT, stops `ci-ok`), and the job `tools` runs zizmor on the workflows (medium and higher; accepted findings with their reasons in `.github/zizmor.yml`) and on a trial workflow with the PR title in a shell command, which it must stop. OpenSSF Scorecard looks at `main` weekly (`scorecard.yml`, also started by the pulse); its alerts become tickets like those of CodeQL, except the checks we decided against (`SCORECARD_ACCEPTED` in `security-tickets.mjs`, each with its reason). Dependabot waits 7 days after a release | `workflows.test.mjs`, `images.test.mjs`, `node-version.test.mjs`, `npm.test.mjs`, `ticket-upkeep.test.mjs`, `pulse.test.mjs` | [agents](../agents/README.md) |
| Errors | Exceptions mapped to RFC 9457 problem responses (`ProblemMappers`, `Problems`). In the server a request outside the limits of the contract is 400 with a Bulgarian `detail` that names each field, sorted, and the list `violations`; always JSON, also for operations that produce a file | Component tests | — |
| Explanation | Timefold score analysis turned into texts per rule and class | [Q002](../quality/Q002-explainability.md) | [ADR 0001](../decisions/0001-timefold-1x-for-open-score-analysis.md) |
| Time grid | Academic hours and the official sheet layout, shared through `timetable-render` | [spec](../spec.md), [example](../reference/example-timetable.png) | [ADR 0015](../decisions/0015-part-time-dated-timeslots.md) |
| Health and metrics | SmallRye Health (`/q/health/ready`, used by every Compose health check), Micrometer with Prometheus on `/q/metrics` in server, export and authentication service; the Compose profile `monitoring` adds Prometheus, which scrapes `/q/metrics` over the Docker network, and Grafana with its data source and the [dashboards](#dashboards) provisioned from `monitoring/`; the client's proxy lets only `/q/health/ready` through, every other `/q/` path answers 404 | Compose `--wait`, `smoke.ps1 -Env stack`, `scripts/smoke.ps1 -Monitoring` in the `container` job, server installation, [metrics](#metrics) | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| Logs and request number | Every request gets a number at the entrance (`RequestNumberFilter` of the library `timetable-requests`, the same in every service; header `X-Request-Id`, kept from the caller only when it is 8 to 64 letters, digits, `.`, `-` or `_`, else created); it is in the log context (`requestId`), on every answer including errors, in the solver threads of a run, in the column `outbox_event.request_id`, in the export of that event and in its calls to the server. Containers log JSON (`quarkus-logging-json`, field `service`), dev and test text; the profile `monitoring` adds Loki (7 days, limited ingestion) and an OpenTelemetry collector that reads the Docker log files. Grafana: `{service_name=~"timetable-.+"} \| requestId = "<number>"`. The web client shows the number behind the message of a failed call („Номер на заявката: …“, `withRequestNumber` in `frontend/src/lib/errors.ts`), so a report leads to its log lines. Never bodies, passwords or tokens | `RequestNumberFilterTest`, `ExportServiceTest`, `SessionResourceTest` (text and JSON) | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| Traces | OpenTelemetry (`quarkus-opentelemetry`) in server, export and auth: HTTP in and out and every SQL statement (JDBC telemetry, statements without their parameters); not the solver loop. The trace crosses the outbox: the server keeps the context of the planning request for the end of its run and writes its W3C `traceparent` into `outbox_event.trace_parent` (`TraceParent` of `timetable-requests`); the event of a move by hand carries the trace and the number of the request that moved the class; the export service continues it in a CONSUMER span `export <event type>`, so one trace holds the request, the event, the export and its calls back to the server. Off by default (`quarkus.otel.sdk.disabled=true`, no exporter, no connection); the category `io.opentelemetry.usage` logs from ERROR on, because Quarkus 3.40 itself calls the API with a null context at every start (#438); `TRACING_OFF=false` with the profile `monitoring` sends the spans over OTLP to the collector and on to Tempo (3 days). Log lines inside a span carry `mdc.traceId`, which the collector makes the `trace_id` of the line in Loki; the Loki data source links it to Tempo, and Tempo links back to the lines of a trace. Measured on the sample (15 s runs, warm JVM): 13 050 and 13 720 moves/s off, 13 913 and 13 932 on, within 5 % | `TraceParentTest`, `OutboxTraceTest`, `TracingOffTest`, `StartupLogTest`, `scripts/smoke.ps1 -Monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| Testing | Unit tests for `control` and `entity`, component tests for endpoints, ConstraintVerifier for rules, integration tests in `timetable-it`, mutation tests | CI | [blueprint](../blueprint.md) |

## Metrics

Every service records the numbers of its own work through one small class in `control` (#312), on top of the
JVM and HTTP numbers Micrometer brings. Prometheus reads them inside the Docker network; from outside `/q/metrics`
answers 404. A label never carries a name, an address, a user name or an id, only one of the fixed values below,
so every metric has at most the listed number of series. Names are as Prometheus shows them.

| Service | Name | Type | Labels (values) | Series | Meaning |
| --- | --- | --- | --- | --- | --- |
| server | `timetable_planning_runs_total` | counter | `kind` (timetable, exams), `event` (started, finished, stopped, failed) | 8 | Planning runs; a stopped run counts once however often it is asked to stop, and also as finished when it ends with its best result |
| server | `timetable_planning_duration_seconds` | timer | `kind` (timetable, exams), `outcome` (finished, failed) | 4 | Time from start to end of a run; runs started before a restart have none |
| server | `timetable_planning_score` | gauge | `kind` (timetable, exams), `level` (hard, medium, soft) | 6 | Score of the last finished run per level; 0 is best. Both solvers score hard and soft today, so `medium` appears only for a three-level score |
| server | `timetable_sheets_built_total` | counter | — | 1 | Sheets of a timetable really built for search and reading (#423); a request answered from memory does not count, a run that is solving counts on every request |
| server | `timetable_published_exams_built_total` | counter | — | 1 | Published exam schedules really built for the lookup by faculty number (#970); a lookup answered from memory does not count |
| server | `timetable_import_total` | counter | `outcome` (accepted, rejected) | 2 | Imports of a perfokarta export; rejected is a whole document refused |
| server | `timetable_import_duration_seconds` | timer | `outcome` (accepted, rejected) | 2 | Time to read and store an import |
| server | `timetable_import_rejected_rows_total` | counter | — | 1 | Warnings of stored imports: rows skipped or read with an assumption, and impossible input |
| export | `timetable_export_duration_seconds` | timer | `format` (html, ical, exam-ical), `outcome` (succeeded, failed) | 6 | Time to build and store the files of one format for one run |
| export | `timetable_export_failures_total` | counter | `format` (html, ical, exam-ical) | 3 | Exports that failed and were rolled back |
| export | `timetable_export_oldest_waiting_seconds` | gauge | — | 1 | Age of the oldest pending outbox event when the poller last looked (every 2 s); 0 when none waits |
| auth | `timetable_login_total` | counter | `outcome` (succeeded, failed, blocked, unavailable) | 4 | Login attempts; blocked is refused by the failed-login limit, unavailable means Keycloak did not answer |
| server | `disk_free_bytes` | gauge | `path` (/) | 1 | Free space of the disk the server's container runs on, the disk of Docker (`DiskSpace`, #317) |
| server | `disk_total_bytes` | gauge | `path` (/) | 1 | Size of that disk; the alert `LittleDiskSpace` fires below 10 % free |
| db | `pg_up` | gauge | `job` (db, keycloak-db) | 2 | 1 when the exporter reaches its database (#316) |
| db | `pg_database_size_bytes` | gauge | `job`, `datname` | 8 | Size of every database of the two PostgreSQL servers |
| db | `pg_stat_database_numbackends` | gauge | `job`, `datname` | 8 | Open connections per database |
| db | `pg_stat_database_deadlocks` | counter | `job`, `datname` | 8 | Deadlocks per database |
| db | `pg_settings_max_connections` | gauge | `job` | 2 | Connections PostgreSQL allows |
| db | `pg_stat_statements_seconds_total` | counter | `user`, `datname`, `queryid` | at most 200 | Time spent in a query of the timetable database |
| db | `pg_stat_statements_calls_total` | counter | `user`, `datname`, `queryid` | at most 200 | How often that query ran |
| db | `pg_stat_statements_query_id` | counter | `queryid`, `query` | at most 200 | Text of that query, 200 characters, `$1` instead of the values |
| keycloak | `keycloak_user_events_total` | counter | `realm`, `event` (login, client_login, refresh_token, logout), `error` | one per error | Logins and token requests Keycloak answered; `error` is empty for a success |
| keycloak | `agroal_active_count` | gauge | `datasource` | 1 | Connections Keycloak uses to its database |
| keycloak | `agroal_available_count` | gauge | `datasource` | 1 | Free connections of that pool |
| keycloak | `agroal_awaiting_count` | gauge | `datasource` | 1 | Requests that wait for a connection |

The `format` values are the exporters of the code; a new exporter adds its own value. The component tests
`PlanningMetricsResourceTest`, `ExportServiceTest` and `LoginMetricsResourceTest` read `/q/metrics` after an action
and check that only these labels appear; `DiskSpaceResourceTest` checks the two disk numbers.

The rows of `db` and `keycloak` are no code of ours (#316). Two exporters (`postgres_exporter`) read the statistics of the
two PostgreSQL servers, and Keycloak answers `/metrics` on its management port 9000. That port is published nowhere, and
neither the client's nginx nor Caddy forwards to it. Prometheus keeps only the names that a dashboard or an alert reads
(`metric_relabel_configs`): about 200 series instead of 2600.

The exporters log in as `statistics`. The service `statistics-user` (`monitoring/postgres/statistics-user.sh`) creates
this user at every start with the profile: `pg_read_all_stats`, no right on any table, read-only transactions, at most
five connections. The user and the extension `pg_stat_statements` live in the maintenance database `postgres`, so the
timetable database and its backups stay as they are. PostgreSQL replaces the values of a query by `$1`, and commands
such as `ALTER ROLE`, whose text could hold a password, are not recorded (`track_utility=off`).

`COMPOSE_PROFILES=monitoring` switches it on: `db` then loads `pg_stat_statements`, and `keycloak` reads
`monitoring/keycloak/monitoring.env`. The option `--profile monitoring` alone starts the containers, but Compose does not
show it to other services: the slowest queries and Keycloak stay empty, and `statistics-user` says so in its log. Without
the profile both run with their defaults. Switching the profile recreates `db` and `keycloak`, which takes some seconds.
`tools/monitoring/databases.test.mjs` checks both settings, `scripts/smoke.ps1 -Monitoring` the rights and the ports.

### Alerts

Prometheus evaluates the rules of `monitoring/prometheus/rules/timetable.rules.yml` (#317): a service down, many
server errors, slow answers, planning that fails or takes too long, export events that wait, many failed logins,
little disk and little memory. Every rule has a severity, a waiting time and a link to its instruction in
[`docs/operations/alerts.md`](../operations/alerts.md); `promtool test rules` checks with invented numbers that each
fires and stays quiet as expected (CI job `alerts`). `tools/monitoring/alert-status.mjs` gives the names of the
firing alerts as JSON, without labels or values, for tickets from alerts (#319). Nothing is sent anywhere yet.

### Dashboards

Grafana loads four dashboards at start (#313, #316), folder *Timetable*, without a click: provisioning
`monitoring/grafana/provisioning/dashboards/timetable.yaml` reads the files of `monitoring/grafana/dashboards`,
which `tools/monitoring/build-dashboards.mjs` writes (change that file, then run it; a test fails when the
files differ). Every panel has a title, a unit and its question as description.

| Dashboard | uid | Panels |
| --- | --- | --- |
| Timetable: overview | `timetable-overview` | services up, requests and 5xx answers per second, five slowest addresses, heap |
| Timetable: planning | `timetable-planning` | runs by kind and event, average duration, score per kind and level over time, imports |
| Timetable: export and login | `timetable-export-login` | oldest waiting event, export duration and count per format, failed exports, logins by outcome, blocked logins |
| Timetable: databases and login | `timetable-databases` | both databases and Keycloak up, database size, free disk, connections, ten slowest queries of the timetable database; answer time, errors, logins, database connections and heap of Keycloak |

Counters are shown as totals since the service started: they appear at their first event, so `increase()`
would miss it. Counts of events that may not have happened end in `or on() vector(0)`, so a quiet system
shows 0, not an empty panel. `node tools/monitoring/dashboards.mjs` checks the files: title, unit,
description and data source of every panel, and every metric name against the names of `/q/metrics`
(`--metrics <file or URL>`, or `--prometheus <URL>` for all names Prometheus scraped) together with the
meters of the table above, which appear only at their first event; `--data` also requires a series for every
query. Its tests are in `tools/monitoring/dashboards.test.mjs`; `scripts/smoke.ps1 -Monitoring` in the
`monitoring` job plans the sample, waits for its export, logs in once and runs it with `--data`.
