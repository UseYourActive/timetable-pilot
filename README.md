# Timetable generator

[![CI](https://github.com/UseYourActive/timetable-pilot/actions/workflows/ci.yml/badge.svg)](https://github.com/UseYourActive/timetable-pilot/actions/workflows/ci.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=UseYourActive_timetable-pilot&metric=alert_status)](https://sonarcloud.io/project/overview?id=UseYourActive_timetable-pilot)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

Plans weekly university timetables, and later exam schedules, from the teaching load of the departments. It respects rooms, teachers and student groups, and explains which rules a timetable breaks and why. Master's thesis project at the Technical University of Varna.

**[Documentation](https://useyouractive.github.io/timetable-pilot/)** · [Open tickets](https://github.com/UseYourActive/timetable-pilot/issues) · [What must be delivered](docs/annotation.md)

## What it does today

- Imports the teaching load exported from the university's system
- Plans every class to a time and a room, following 17 rules that are set in a configuration file
- Explains each broken rule with examples
- Shows timetables per group in the official layout, and exports them as HTML

In progress: exam schedules, login and roles, publishing, editing by hand, calendar files, and search by faculty number. The [milestones](https://github.com/UseYourActive/timetable-pilot/milestones) show how far each one is.

## Start it on your computer

You need JDK 21, Node 24, Docker and PowerShell.

```powershell
./scripts/bootstrap.ps1   # check the tools and install packages, once
./scripts/run.ps1         # start everything, import the sample and plan it
./scripts/down.ps1        # stop
```

Then open <http://localhost:5173>. The API is described at <http://localhost:8095/q/swagger-ui>. `./scripts/doctor.ps1` helps when something does not start, and `./scripts/test.ps1` runs the tests.

## Start the whole system with Docker Compose

Each module runs in its own container: client (nginx serving the built app and forwarding `/api`), server, export service and PostgreSQL. You need Docker; building the images yourself also needs JDK 21.

```sh
./mvnw -pl timetable-api,timetable-render,timetable-app,timetable-export package -DskipTests
docker compose up --build --wait   # start client, server, export and PostgreSQL
docker compose down                # stop; the data stays in the volume db-data
```

Then open <http://localhost:8088>. Without the Maven step, `docker compose up` pulls the released images instead. The settings (port, database account, image version) are in [`.env.example`](.env.example); copy it to `.env` to change them. `docker compose down -v` also deletes the data, and `./scripts/smoke.ps1 -Env stack` checks a running stack.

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
| `frontend` | Client |
| `docs`, `site` | Documentation and its website |
| `data` | Sample input and the official timetables and exam schedules |
| `thesis` | Text and diagrams of the diploma thesis, in Bulgarian |
| `agents`, `tools`, `.github` | Automation: how tickets become reviewed and merged changes |

Read more: [architecture](docs/architecture/README.md), [decisions](docs/decisions/README.md), [quality targets](docs/quality/README.md), [how the automation works](docs/agents/README.md).

## Contributing

Ideas and bug reports are welcome as [tickets](https://github.com/UseYourActive/timetable-pilot/issues/new/choose). The working rules are in [AGENTS.md](AGENTS.md).

## Licence

The code is available under the [MIT licence](LICENSE). The licence does not cover the university's data in `data/` and `docs/reference/`, such as timetables, exam schedules and teaching loads. Those belong to the Technical University of Varna.
