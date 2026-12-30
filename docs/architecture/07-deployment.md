# 7. Deployment

LikeC4 view: [Docker Compose](https://useyouractive.github.io/timetable-pilot/c4/#/view/composeStack/) (`composeStack` in [model.c4](model.c4)). One file,
[`compose.yaml`](../../compose.yaml), starts the whole system on one computer with one network.
After the Maven build, `node tools/e2e/stack.mjs` starts it with the development users: it starts Keycloak first, reads
the secrets of the clients `timetable-auth` and `timetable-export` from it and hands them to `auth` and `export`. Then open
`http://localhost:8088`. The commands are in the
[README](../../README.md#start-the-whole-system-with-docker-compose).

```mermaid
flowchart TB
  user([Browser, calendar app]) -->|:8088| client
  user -->|:8180 login console| keycloak
  subgraph compose[Docker Compose project timetable, one network]
    client[client<br/>nginx, frontend build] -->|/api, /q| server[server<br/>Temurin 21 JRE]
    client -->|/auth| auth[auth<br/>Temurin 21 JRE]
    export[export<br/>Temurin 21 JRE] --> server
    server --> db[(db<br/>PostgreSQL 17<br/>volume db-data)]
    export --> db
    server --> keycloak[keycloak<br/>Keycloak 26]
    auth --> keycloak
    export --> keycloak
    keycloak --> keycloakDb[(keycloak-db<br/>PostgreSQL 17<br/>volume keycloak-data)]
    prometheus[prometheus<br/>profile monitoring<br/>volume prometheus-data] -->|/q/metrics| server
    grafana[grafana<br/>profile monitoring<br/>volume grafana-data] --> prometheus
    grafana --> loki[loki<br/>profile monitoring<br/>volume loki-data]
    collector[collector<br/>profile monitoring<br/>Docker log files read-only] --> loki
    collector --> tempo[tempo<br/>profile monitoring<br/>volume tempo-data]
    grafana --> tempo
    prometheus -->|management port 9000| keycloak
    prometheus --> dbExporter[db-exporter<br/>profile monitoring] --> db
    prometheus --> keycloakDbExporter[keycloak-db-exporter<br/>profile monitoring] --> keycloakDb
    statisticsUser[statistics-user<br/>profile monitoring, ends after its work] --> db
    statisticsUser --> keycloakDb
  end
  user -->|127.0.0.1:3000| grafana
```

| Service | Image | Port on the computer | Waits for | Settings |
| --- | --- | --- | --- | --- |
| `client` | `…/client` (`frontend/Dockerfile`) | `CLIENT_PORT`, 8088 | `server`, `auth` healthy; restarts when Compose recreates them (nginx keeps their address) | `SERVER_URL`, `AUTH_URL` |
| `server` | `…/server` (`timetable-app`) | — | `db`, `keycloak` healthy | datasource, `QUARKUS_OIDC_AUTH_SERVER_URL` |
| `export` | `…/export` (`timetable-export`) | — | `server` healthy (its migrations create the tables) | datasource, server URL, `EXPORT_CLIENT_SECRET` |
| `auth` | `…/auth` (`timetable-auth`) | — | `keycloak` healthy | `AUTH_CLIENT_SECRET`, `AUTH_COOKIE_SECURE` |
| `keycloak` | `quay.io/keycloak/keycloak` | `KEYCLOAK_PORT`, 8180 | `keycloak-db` healthy | realm from `keycloak/realm`, `KEYCLOAK_URL` as issuer |
| `keycloak-db` | `postgres:17-alpine` | — | — | named volume `keycloak-data` |
| `db` | `postgres:17-alpine` | — | — | named volume `db-data` |
| `prometheus` | `prom/prometheus` (profile `monitoring`) | `PROMETHEUS_PORT`, 9090 on 127.0.0.1 | — | `monitoring/prometheus/prometheus.yml`, `PROMETHEUS_RETENTION`, named volume `prometheus-data` |
| `grafana` | `grafana/grafana` (profile `monitoring`) | `GRAFANA_PORT`, 3000 on 127.0.0.1 | `prometheus`, `loki`, `tempo` healthy | `monitoring/grafana/provisioning`, `GRAFANA_ADMIN_PASSWORD` (local default in `compose.override.yaml`), named volume `grafana-data` |
| `loki` | `grafana/loki` (profile `monitoring`) | — | — | `monitoring/loki/loki.yaml` (7 days, ingestion limits), named volume `loki-data` |
| `collector` | `otel/opentelemetry-collector-contrib` (profile `monitoring`) | — | `loki`, `tempo` healthy | `monitoring/collector/collector.yaml`, `/var/lib/docker/containers` read-only; receives the traces of `server`, `export`, `auth` on 4317 |
| `tempo` | `grafana/tempo` (profile `monitoring`) | — | — | `monitoring/tempo/tempo.yaml` (3 days), named volume `tempo-data` |
| `statistics-user` | `postgres:17-alpine` (profile `monitoring`) | — | `db`, `keycloak-db` healthy | creates the user `statistics` in both databases and ends (`monitoring/postgres/statistics-user.sh`), `STATISTICS_PASSWORD` |
| `db-exporter` | `prometheuscommunity/postgres-exporter` (profile `monitoring`) | — | `statistics-user` ended with 0 | statistics of `db` with the slowest queries, `STATISTICS_PASSWORD` |
| `keycloak-db-exporter` | `prometheuscommunity/postgres-exporter` (profile `monitoring`) | — | `statistics-user` ended with 0 | statistics of `keycloak-db`, `STATISTICS_PASSWORD` |

The images of `server`, `export`, `auth` and `client` are published to the GitHub container registry
(`IMAGE_REGISTRY`, `TIMETABLE_VERSION`); once a release is published, Compose can pull them instead of a local build. Every service has a health check,
so `--wait` returns only when the system answers. `compose.override.yaml` adds the development users and is for local
work only. The defaults of all settings are in `.env.example`. The services of the profile `monitoring` start only with
it: `COMPOSE_PROFILES=monitoring node tools/e2e/stack.mjs` ([ADR 0018](../decisions/0018-monitoring-stack.md)).

For development, `scripts/up.ps1` and `scripts/run.ps1` start the server with Quarkus Dev Services instead
([ADR 0005](../decisions/0005-local-ports-and-dev-services.md)); the agent workspace starts it without Keycloak
([access](access.md), [workspace](../agents/workspace.md)).
