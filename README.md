# Timetable generator

[![CI](https://github.com/UseYourActive/timetable-pilot/actions/workflows/ci.yml/badge.svg)](https://github.com/UseYourActive/timetable-pilot/actions/workflows/ci.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=UseYourActive_timetable-pilot&metric=alert_status)](https://sonarcloud.io/project/overview?id=UseYourActive_timetable-pilot)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

Plans weekly university timetables, and later exam schedules, from the teaching load of the departments. It respects rooms, teachers and student groups, and explains which rules a timetable breaks and why. Master's thesis project at the Technical University of Varna.

**[Documentation](https://useyouractive.github.io/timetable-pilot/)** · [Open tickets](https://github.com/UseYourActive/timetable-pilot/issues) · [What must be delivered](docs/annotation.md) · [The thesis, newest PDF](https://useyouractive.github.io/timetable-pilot/thesis)

## What it does today

The five steps of the [documentation](https://useyouractive.github.io/timetable-pilot/), for weekly timetables and for exam sessions:

1. **Import:** reads the teaching load exported from the university's system
2. **Plan:** places every class at a time and in a room, following 23 rules whose level and weight are set in a configuration file; exam sessions follow rules of their own
3. **Explain:** lists each broken rule with its reason and examples
4. **Correct:** staff move or pin classes in the grid and let the rest be planned again
5. **Publish:** staff log in to publish; everybody sees published timetables in the official layout, finds their own by faculty number, and exports them as HTML or exam calendars as iCalendar files

The [milestones](https://github.com/UseYourActive/timetable-pilot/milestones) and the [project status](https://useyouractive.github.io/timetable-pilot/status) show what is still being built.

## Start it on your computer

You need JDK 21, Node 26, Docker and PowerShell.

```powershell
./scripts/bootstrap.ps1   # check the tools and install packages, once
./scripts/run.ps1         # start everything, import the sample and plan it
./scripts/down.ps1        # stop
```

Then open <http://localhost:5173>. The API is described at <http://localhost:8095/q/swagger-ui>. `./scripts/doctor.ps1` helps when something does not start, and `./scripts/test.ps1` runs the tests.

## Start the whole system with Docker Compose

Each module runs in its own container: client (nginx serving the built app and forwarding `/api` and `/auth`), server, export service, authentication service, Keycloak and two PostgreSQL databases. You need JDK 21, Node 26 (no `npm install`) and Docker.

```sh
./mvnw -pl timetable-api,timetable-render,timetable-requests,timetable-app,timetable-export,timetable-auth package -DskipTests
node tools/e2e/stack.mjs    # build the images, start everything, hand over the login secrets
docker compose down         # stop; the data stays
```

Then open <http://localhost:8088> and log in as one of the [development users](#users-and-roles-keycloak), for example `staff.dev` with `dev-staff-password`.

- **Start again or apply a changed setting:** run `node tools/e2e/stack.mjs` again. A plain `docker compose up` afterwards breaks the login: Keycloak generates the secrets of the login and export services, only the script hands them over, and Compose then starts both services without them. Running the script again repairs it.
- **Stop:** `docker compose down` keeps the data. `node tools/e2e/stack.mjs --down` and `docker compose down -v` **delete** it, together with the users and secrets of Keycloak.
- **Settings:** ports, database account and image version are in [`.env.example`](.env.example); copy it to `.env` to change them. A variable set in the shell wins over `.env`. Change `KEYCLOAK_PORT` and `KEYCLOAK_URL` together.
- **Released images:** Compose can pull the images instead of building them, but only once a [release](https://github.com/UseYourActive/timetable-pilot/releases) is published. Until then the Maven step is needed.

`./scripts/smoke.ps1 -Env stack` checks a running stack. The browser tests walk the main path (import, generate, broken rules, sheets, publish, HTML export) and check every page against WCAG 2.2 AA with axe: on the running stack, `npm run e2e:stack` in `frontend` (once `npm ci` and `npm run e2e:browser`, or `npm run e2e:browser:deps` on a Linux machine that lacks the libraries of Chromium; it installs them with `apt-get`). `npm run e2e` checks the public search at phone and desktop width, an exam session from its file to the visitor, and a timetable changed by hand, with every axe rule: `E2E_BASE_URL=http://localhost:8088 E2E_STAFF_TOKEN=... npm run e2e` on the running stack after the main path (the token is the `accessToken` that `/auth/login` answers), or [on the workspace server](docs/agents/workspace.md#browser-tests). A failed test leaves a trace and a screenshot in `frontend/test-results`.

### Users and roles (Keycloak)

Keycloak runs at <http://localhost:8180> (`KEYCLOAK_PORT`) with its own PostgreSQL (volume `keycloak-data`). The realm `timetable` is kept as code in [`keycloak/realm/timetable-realm.json`](keycloak/realm/timetable-realm.json): the roles `admin` and `staff`, the client `timetable-auth` of the authentication service and the client `timetable-api` that the server only verifies tokens for. It is imported on the first start; a realm that already exists is left alone, so after changing the file run `node tools/e2e/stack.mjs --down` and start again (local, deletes the data) or apply the change in the console (server). The file holds no user and no secret: Keycloak generates the secret of `timetable-auth` at import.

For local work, Compose also reads [`compose.override.yaml`](compose.override.yaml), which adds the development users of [`keycloak/dev/timetable-users-0.json`](keycloak/dev/timetable-users-0.json) and the console login `admin` / `admin`:

| User | Password | Roles |
| --- | --- | --- |
| `admin.dev` | `dev-admin-password` | `admin`, `staff` |
| `staff.dev` | `dev-staff-password` | `staff` |

These passwords are public and valid only in a local stack. For the online version on one server, which creates its own passwords and updates itself, see [docs/operations/server.md](docs/operations/server.md) (ADR 0017). On a server of your own without it, start without the override and create the first console administrator once with a password of your own:

```sh
docker compose -f compose.yaml up -d --wait
KC_ADMIN_PASSWORD=... docker compose -f compose.yaml run --rm -e KC_ADMIN_PASSWORD keycloak bootstrap-admin user --username admin --password:env KC_ADMIN_PASSWORD
```

The authentication service `auth` (ADR 0010, contract [`timetable-auth/src/main/openapi/auth.yaml`](timetable-auth/src/main/openapi/auth.yaml)) is reached through the client at `/auth/`: `POST /auth/login`, `/auth/refresh`, `/auth/logout`, and for administrators `PUT`/`DELETE /auth/users/{username}/roles/{admin|staff}`.

`node tools/e2e/stack.mjs` hands the secrets of the Keycloak clients over by itself. Only a stack without the development users, started with `-f compose.yaml` as above, needs them by hand: after the first start copy the secret of the client `timetable-auth` from the console (*Clients* → `timetable-auth` → *Credentials*) into `.env` as `AUTH_CLIENT_SECRET`, the one of `timetable-export` as `EXPORT_CLIENT_SECRET` (the export service reads drafts with it, #26), and run `docker compose -f compose.yaml up -d --wait` again.

To add a user, log in to the console (<http://localhost:8180/admin>), choose the realm `timetable`, then *Users* → *Add user*; set a password under *Credentials* and give the role `admin` or `staff` under *Role mapping* → *Assign role* → *Filter by realm roles*. To add a development user for everyone, add it to `keycloak/dev/timetable-users-0.json` (never to `keycloak/realm`, which a test keeps free of users) and run `node tools/e2e/stack.mjs --down`, which deletes the data, and `node tools/e2e/stack.mjs` again.

### Monitoring (Prometheus and Grafana)

Off by default. This starts the same stack, or adds to the running one, with the login secrets:

```sh
COMPOSE_PROFILES=monitoring node tools/e2e/stack.mjs                      # with monitoring
COMPOSE_PROFILES=monitoring TRACING_OFF=false node tools/e2e/stack.mjs    # with monitoring and traces
docker compose --profile monitoring down                                  # stop it all; the data stays
```

With monitoring running, `docker compose --profile monitoring down -v` stops it all and deletes the data; `node tools/e2e/stack.mjs --down` alone leaves the monitoring containers running.

In PowerShell, or to keep it on, write `COMPOSE_PROFILES=monitoring` (and `TRACING_OFF=false`) into `.env` instead and run `node tools/e2e/stack.mjs`. A plain `docker compose --profile monitoring up` breaks the login like every plain `up`, and shows neither the slowest queries nor the numbers of Keycloak: `db` and `keycloak` read the variable `COMPOSE_PROFILES`.

Prometheus (<http://localhost:9090>) collects the numbers of the server every 15 seconds, and Grafana (<http://localhost:3000>) has Prometheus already set up as its data source. The Grafana login `admin` / `admin` is a local default of `compose.override.yaml`; set `GRAFANA_ADMIN_PASSWORD` in `.env` before the first start to choose your own. `./scripts/smoke.ps1 -Monitoring` checks it. Why these tools and how much memory they need: [ADR 0018](docs/decisions/0018-monitoring-stack.md).

The dashboard *Timetable: databases and login* shows size, connections and the ten slowest queries of the timetable database and the numbers of Keycloak. The exporters log in as the user `statistics`, who can read no table; its password `statistics` is a local default too (`STATISTICS_PASSWORD`).

With `TRACING_OFF=false`, server, export and auth send their traces to Tempo: in Grafana > Explore > Loki the link *Trace* next to a log line opens its trace, which shows which service and which SQL statement took the time. Without it nothing is traced or sent.

## How it is built

| Part | Technology |
| --- | --- |
| Server | Java 21, Quarkus, Hibernate ORM with Panache, PostgreSQL |
| Planning | Timefold Solver, one class per rule |
| Client | React, TypeScript, Material UI |
| Contract between them | [OpenAPI](timetable-api/src/main/openapi/openapi.yaml) |

| Folder | Content |
| --- | --- |
| `timetable-api`, `timetable-app`, `timetable-it` | Contract, server, tests of the container image |
| `timetable-export`, `timetable-render` | Export service, rendering shared by server and export |
| `compose.yaml`, `frontend/Dockerfile` | The whole system in containers |
| `keycloak` | The Keycloak realm (`realm`) and the local development users (`dev`) |
| `frontend` | Client |
| `docs`, `site` | Documentation and its website |
| `data` | Sample input and the official timetables and exam schedules |
| `thesis` | Text and diagrams of the diploma thesis, in Bulgarian |
| `agents`, `tools`, `.github` | Automation: how tickets become reviewed and merged changes |

Read more: [architecture](docs/architecture/README.md), [decisions](docs/decisions/README.md), [quality targets](docs/quality/README.md), [how the automation works](docs/agents/README.md).

## Contributing

Ideas and bug reports are welcome as [tickets](https://github.com/UseYourActive/timetable-pilot/issues/new/choose). How a change gets from ticket to merge is in [CONTRIBUTING.md](CONTRIBUTING.md), the working rules in [AGENTS.md](AGENTS.md), and what changed in each version in the [releases](https://github.com/UseYourActive/timetable-pilot/releases) and [CHANGELOG.md](CHANGELOG.md). Report security problems privately, as [SECURITY.md](SECURITY.md) describes.

## Licence

The code is available under the [MIT licence](LICENSE). The licence does not cover the university's data in `data/` and `docs/reference/`, such as timetables, exam schedules and teaching loads. Those belong to the Technical University of Varna.
