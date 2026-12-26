# Architecture (arc42)

The architecture of the timetable system in the chapters of [arc42](https://arc42.org), written after the containers
existed so that it describes what is really there. Decisions are not repeated: each chapter links its ADR. The
[C4 model](https://useyouractive.github.io/timetable-pilot/c4/) ([`model.c4`](model.c4)) shows the same parts as a map to click through.

| No. | Chapter | Diagram |
| --- | --- | --- |
| 1 | [Goals](01-goals.md) | — |
| 2 | [Constraints](02-constraints.md) | — |
| 3 | [Context](03-context.md) | LikeC4 `index`, Mermaid |
| 4 | [Solution strategy](04-solution-strategy.md) | — |
| 5 | [Building blocks](05-building-blocks.md) | LikeC4 `containers`, `server`, `exportService`, `authService`, Mermaid |
| 6 | [Runtime](06-runtime.md) | Mermaid; more in [flows and states](flows.md) |
| 7 | [Deployment](07-deployment.md) | LikeC4 `composeStack`, Mermaid |
| 8 | [Cross-cutting concepts](08-concepts.md) | Mermaid; [access](access.md), [database](database.md) |
| 9 | [Decisions](../decisions/README.md) | — |
| 10 | [Quality targets](../quality/README.md) | — |
| 11 | [Risks and technical debt](11-risks.md) | — |
| 12 | [Glossary](12-glossary.md) | — |

## In short

Staff and visitors use a React client (`client`). It talks to the server (`timetable-app`, Quarkus) only through
the OpenAPI contract (`timetable-api`). The server holds the data, plans timetables and exams, and stores everything in
PostgreSQL. Two parts run on their own: the export service (`timetable-export`,
[ADR 0009](../decisions/0009-export-service-and-event.md)) and the authentication service (`timetable-auth`,
[ADR 0010](../decisions/0010-auth-service.md)), which stands in front of Keycloak. `docker compose up` starts all of
them ([deployment](07-deployment.md)).

`tools/docs/architecture.test.mjs` keeps the chapters and the model in line with `compose.yaml`: every service must be a
deployment node of the model, an instance of a container of the containers view, and named in chapters 5 and 7.
