# 2. Constraints

| Constraint | Source | Effect |
| --- | --- | --- |
| Java 21, Quarkus, Timefold Solver Community | [annotation](../annotation.md), [ADR 0006](../decisions/0006-java-21.md), [ADR 0001](../decisions/0001-timefold-1x-for-open-score-analysis.md) | Timefold 1.x, because its score analysis is open source |
| Hibernate ORM with Panache, PostgreSQL | annotation, [ADR 0007](../decisions/0007-hibernate-panache.md) | JPA rows and repositories in `control`, records in `entity` |
| React and Material UI, only through the REST API | annotation, [ADR 0004](../decisions/0004-frontend-stack.md) | The client is generated from the OpenAPI contract |
| Keycloak through a separate authentication service | annotation, [ADR 0010](../decisions/0010-auth-service.md) | Own container `auth`; other modules only check the token |
| Each module in its own container, Docker Compose | annotation | One `compose.yaml` starts everything ([deployment](07-deployment.md)) |
| Every rule a Strategy, level and weight in configuration | annotation, [ADR 0008](../decisions/0008-constraints-as-strategies.md) | One class per rule |
| Exporters observe a "planning finished" event | annotation, [ADR 0009](../decisions/0009-export-service-and-event.md) | Outbox table, no message broker |
| No cloud services; runs on one computer | [blueprint](../blueprint.md), [ADR 0005](../decisions/0005-local-ports-and-dev-services.md) | Dev Services for local work |
| The official layout of the timetable | [example timetable](../reference/example-timetable.png), [spec](../spec.md) | Fixed time grid and sheet layout |
