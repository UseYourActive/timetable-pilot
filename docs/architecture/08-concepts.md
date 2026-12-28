# 8. Cross-cutting concepts

The concepts that every module follows. The [Containers](https://useyouractive.github.io/timetable-pilot/c4/view/containers/) view shows where they apply.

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
| Rules as strategies | One `PlanningConstraint` class per rule; level (`HARD`, `SOFT` or `OFF`) and weight in `application.properties` | ConstraintVerifier test per rule | [ADR 0008](../decisions/0008-constraints-as-strategies.md), [Q003](../quality/Q003-extensibility.md) |
| Events | Transactional outbox (`outbox_event`) and a CDI event in the export service; no broker | [flows](flows.md#the-planning-finished-event) | [ADR 0009](../decisions/0009-export-service-and-event.md) |
| Security | Bearer tokens of the realm `timetable`; deny by default; published timetables are public | [access](access.md), component tests | [ADR 0010](../decisions/0010-auth-service.md), [Q004](../quality/Q004-access-control.md) |
| Code scanning | CodeQL with `security-extended` for Java, TypeScript and the workflows, from `.github/codeql/codeql-config.yml`; generated code and the planted faults of the agent evaluation are left out by path, each with its reason. Alerts on `main` become tickets (`security-tickets.mjs`): critical P0, high P1, medium P2, low P3 with at most three open | `workflows.test.mjs`, `ticket-upkeep.test.mjs`; decisions per rule in [CodeQL rules](../reference/codeql-extended.md) | [agents](../agents/README.md) |
| Errors | Exceptions mapped to RFC 9457 problem responses (`ProblemMappers`, `Problems`) | Component tests | — |
| Explanation | Timefold score analysis turned into texts per rule and class | [Q002](../quality/Q002-explainability.md) | [ADR 0001](../decisions/0001-timefold-1x-for-open-score-analysis.md) |
| Time grid | Academic hours and the official sheet layout, shared through `timetable-render` | [spec](../spec.md), [example](../reference/example-timetable.png) | [ADR 0015](../decisions/0015-part-time-dated-timeslots.md) |
| Health and metrics | SmallRye Health (`/q/health/ready`, used by every Compose health check), Micrometer with Prometheus; the Compose profile `monitoring` adds Prometheus, which scrapes `/q/metrics` over the Docker network, and Grafana with its data source provisioned from `monitoring/` | Compose `--wait`, `scripts/smoke.ps1 -Monitoring` in the `container` job | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| Logs and request number | Every request gets a number at the entrance (`RequestNumberFilter` of the library `timetable-requests`, the same in every service; header `X-Request-Id`, kept from the caller only when it is 8 to 64 letters, digits, `.`, `-` or `_`, else created); it is in the log context (`requestId`), on every answer including errors, in the solver threads of a run, in the column `outbox_event.request_id`, in the export of that event and in its calls to the server. Containers log JSON (`quarkus-logging-json`, field `service`), dev and test text; the profile `monitoring` adds Loki (7 days, limited ingestion) and an OpenTelemetry collector that reads the Docker log files. Grafana: `{service_name=~"timetable-.+"} \| requestId = "<number>"`. Never bodies, passwords or tokens | `RequestNumberFilterTest`, `ExportServiceTest`, `SessionResourceTest` (text and JSON) | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| Testing | Unit tests for `control` and `entity`, component tests for endpoints, ConstraintVerifier for rules, integration tests in `timetable-it`, mutation tests | CI | [blueprint](../blueprint.md) |
