# 7. Deployment

LikeC4 view: [Docker Compose](https://useyouractive.github.io/timetable-pilot/c4/view/composeStack/) (`composeStack` in [model.c4](model.c4)). One file,
[`compose.yaml`](../../compose.yaml), starts the whole system on one computer with one network:
`docker compose up --build --wait`, then open `http://localhost:8088`.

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
  end
```

| Service | Image | Port on the computer | Waits for | Settings |
| --- | --- | --- | --- | --- |
| `client` | `…/client` (`frontend/Dockerfile`) | `CLIENT_PORT`, 8088 | `server`, `auth` healthy | `SERVER_URL`, `AUTH_URL` |
| `server` | `…/server` (`timetable-app`) | — | `db`, `keycloak` healthy | datasource, `QUARKUS_OIDC_AUTH_SERVER_URL` |
| `export` | `…/export` (`timetable-export`) | — | `server` healthy (its migrations create the tables) | datasource, server URL, `EXPORT_CLIENT_SECRET` |
| `auth` | `…/auth` (`timetable-auth`) | — | `keycloak` healthy | `AUTH_CLIENT_SECRET`, `AUTH_COOKIE_SECURE` |
| `keycloak` | `quay.io/keycloak/keycloak` | `KEYCLOAK_PORT`, 8180 | `keycloak-db` healthy | realm from `keycloak/realm`, `KEYCLOAK_URL` as issuer |
| `keycloak-db` | `postgres:17-alpine` | — | — | named volume `keycloak-data` |
| `db` | `postgres:17-alpine` | — | — | named volume `db-data` |

The images of `server`, `export`, `auth` and `client` are published to the GitHub container registry
(`IMAGE_REGISTRY`, `TIMETABLE_VERSION`); without a local build Compose pulls them. Every service has a health check,
so `--wait` returns only when the system answers. `compose.override.yaml` adds the development users and is for local
work only. The defaults of all settings are in `.env.example`.

For development, `scripts/up.ps1` and `scripts/run.ps1` start the server with Quarkus Dev Services instead
([ADR 0005](../decisions/0005-local-ports-and-dev-services.md)); the agent workspace starts it without Keycloak
([access](access.md), [workspace](../agents/workspace.md)).
