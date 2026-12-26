# 4. Solution strategy

| Goal or constraint | Approach | Decision |
| --- | --- | --- |
| Good timetables in minutes (Q001) | Timefold local search over weekly classes; hard, medium and soft levels | [ADR 0001](../decisions/0001-timefold-1x-for-open-score-analysis.md) |
| Exams with the same machinery (F8, Q006) | Own planning solution and named solver, shared rooms, groups and rule configuration | [ADR 0012](../decisions/0012-exam-planning-model.md) |
| Part-time study | Dated timeslots in the weekly solution | [ADR 0015](../decisions/0015-part-time-dated-timeslots.md) |
| New rule without changing others (Q003, F3) | One `PlanningConstraint` class per rule; level and weight in `application.properties` | [ADR 0008](../decisions/0008-constraints-as-strategies.md) |
| Explanation (Q002, F15) | Timefold score analysis turned into texts per rule and class | [flows](flows.md) |
| Reproducible results | Store the import as it came and solutions as assignments only | [ADR 0003](../decisions/0003-store-assignments-not-solutions.md) |
| New export format without changing others (F12) | Outbox event, CDI event in the export service, one exporter per format | [ADR 0009](../decisions/0009-export-service-and-event.md) |
| Roles (F14, Q004) | Keycloak behind an own authentication service; the server checks bearer tokens | [ADR 0010](../decisions/0010-auth-service.md) |
| One contract for server and client | OpenAPI first: JAX-RS interfaces, DTOs and the TypeScript client are generated | [ADR 0004](../decisions/0004-frontend-stack.md) |
| Clear layers in every module | Boundary, control, entity (BCE), checked by ArchUnit | [ADR 0007](../decisions/0007-hibernate-panache.md) |
| Rooms that the perfokarta does not name | A seeded room catalogue | [ADR 0002](../decisions/0002-seeded-room-catalog.md) |
