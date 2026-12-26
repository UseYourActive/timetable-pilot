# Architecture (arc42, trimmed)

## Context

Staff and visitors use a React client (`frontend`). It talks to the server (`timetable-app`, Quarkus) only through
the OpenAPI contract (`timetable-api`). The server holds the data, plans timetables and exams, and stores everything in
PostgreSQL. Two parts run on their own: the export service (`timetable-export`,
[ADR 0009](../decisions/0009-export-service-and-event.md)) and the authentication service (`timetable-auth`,
[ADR 0010](../decisions/0010-auth-service.md)), which stands in front of Keycloak.

| Container | Task |
| --- | --- |
| `client` | Web pages; passes API calls on |
| `server` | REST API, import, planning, storage |
| `export` | Writes files when a planning run has finished |
| `auth` | Login, tokens and roles |
| `keycloak`, `keycloak-db` | Accounts and their database |
| `db` | Input data, timetables and exam schedules |

`docker compose up` starts all of them. The [C4 model](https://useyouractive.github.io/timetable-pilot/c4/) shows the same
parts as a map to click through.

## From import to timetable

```mermaid
sequenceDiagram
  actor Scheduler
  participant UI as React + MUI
  participant API as Quarkus REST (boundary)
  participant Import as datasets.control
  participant Solver as planning.control (Timefold)
  participant DB as Postgres
  Scheduler->>UI: upload perfokarta JSON
  UI->>API: POST /api/datasets
  API->>Import: assemble rows into weekly classes
  Import->>DB: store source + summary
  Scheduler->>UI: Generate
  UI->>API: POST /api/timetables
  API->>Solver: solve in background
  Solver-->>DB: assignments + score when done
  UI->>API: GET /sheets?teacher&specialty&course&group&q
  API-->>UI: sheets with grid layout
  UI->>API: GET /export (same filters)
```

## Building blocks (BCE)

| Component | boundary | control | entity |
| --- | --- | --- | --- |
| `datasets` | `DatasetsResource` | `DatasetService`, `DatasetStore` (Panache: `DatasetRow`, `DatasetListing` projection, `DatasetRepository`), `LessonAssembler`, `RoomNames`, `WeekRanges`, `GroupLabels`, `Memberships` | `ImportResult`, `ImportSettings`, `CourseProjectItem`, `DatasetInfo` |
| `planning` | `TimetablesResource`, `RoomsResource`, `GridResource` | `TimetableService`, `TimetableStore` (Panache: `TimetableRow`, `TimetableRepository`), `RoomCatalog` (Panache: `RoomRow`, `RoomRepository`), `TimetableConstraintProvider` (collects the `PlanningConstraint` classes in `control.constraints`, one per rule, [ADR 0008](../decisions/0008-constraints-as-strategies.md)), `DayLoad`, `ConstraintWeights`, `ProblemBuilder`, `ViolationExplainer`, `Assignments` | `Lesson` (planning entity), `Timetable` (solution), `LessonSpec`, `TimeGrid`, `WeekSet`, `StudentGroup`, `Teacher`, `Room`, `Rule` |
| `export` | — (served by `TimetablesResource`) | `SheetBuilder`, `SheetLayout`, `Names`; `HtmlRenderer` is in the module `timetable-render`, shared with the export service | `Sheet`, `SheetEntry`, `SheetDay`, `SheetRow`, `SheetCell`, `SheetFilter` |
| `exams` ([ADR 0012](../decisions/0012-exam-planning-model.md)) | `ExamSchedulesResource` | `ExamService`, `ExamScheduleService`, `ExamStore`, `ExamConstraintProvider` (one class per rule in `control.constraints`), `ExamExplainer` | `ExamSchedule` (solution), `Exam` (planning entity), `ExamSession`, `ExamSlot`, `ExamPreference` |
| `settings` | `SettingsResource` | `SettingsStore` (Panache: `AppSettingRow`, `AppSettingRepository`) | — |
| `commons` | `ProblemMappers`, `SuccessStatus` filter | — | — |

ArchUnit (`ArchitectureTest`) enforces the layout and the call directions, and keeps JPA classes out of `entity` packages: JPA entities (`*Row`) and Panache repositories live in `control` and map to the domain records ([ADR 0007](../decisions/0007-hibernate-panache.md)).

## Decisions

See [all decisions](../decisions/README.md). The [flows](flows.md), the [database](database.md) and the C4 model (`model.c4`) show the target architecture; planned parts are marked.
