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
| `datasets` | `DatasetsResource` | `DatasetService`, `DatasetStore` (Panache: `DatasetRow`, `DatasetListing` projection, `DatasetRepository`), `LessonAssembler`, `RoomNames`, `WeekRanges`, `GroupLabels`, `Memberships`, `ReferenceTables` (specialties, biweekly disciplines), `ImportConfig` | `ImportResult`, `ImportSettings`, `ImportCounts`, `CourseProjectItem`, `DatasetInfo`, `SpecialtyInfo`, `RoomRequest`, `BiweeklyRule` |
| `planning` | `TimetablesResource`, `RoomsResource`, `GridResource`, `PlanningProblemMappers` | `TimetableService`, `TimetableStore` (Panache: `TimetableRow`, `TimetableRepository`, `OutboxEventRow`, `OutboxEventRepository`), `RoomCatalog` (Panache: `RoomRow`, `RoomRepository`), `TimetableConstraintProvider` (collects the `PlanningConstraint` classes in `control.constraints`, one per rule, [ADR 0008](../decisions/0008-constraints-as-strategies.md)), `DayLoad`, `ConstraintWeights`, `ConstraintConfig`, `ProblemBuilder`, `ViolationExplainer`, `PartTimeCapacity`, `Assignments`, `Moves` and `Pins` (editing by hand), `Substitutions` (dated absences) | `Lesson` (planning entity), `Timetable` (solution), `LessonSpec`, `TimeGrid`, `Timeslot`, `TermCalendar`, `WeekSet`, `StudentGroup`, `Teacher`, `Room`, `Rule`, `Publication`, `OutboxEvent`, `Move`, `Substitution`, `DatedAbsence` |
| `export` | — (served by `TimetablesResource`) | `SheetBuilder`, `SheetLayout`, `Names`, `ExportFileStore` (Panache: `ExportFileRow`, `ExportFileRepository`; the files of the export service); `HtmlRenderer` is in the module `timetable-render`, shared with the export service | `Sheet`, `SheetEntry`, `SheetDay`, `SheetRow`, `SheetCell`, `SheetFilter`, `ExportFile` |
| `exams` ([ADR 0012](../decisions/0012-exam-planning-model.md)) | `ExamSchedulesResource` | `ExamService`, `ExamScheduleService`, `ExamStore` (Panache: `ExamSessionRow`, `ExamScheduleRow`, `ExamEventRow` and their repositories), `ExamProblemBuilder`, `ExamPlacements`, `OfficialExams` (the official schedules as input), `ExamConstraintProvider` (one class per rule in `control.constraints`), `ExamConstraintWeights`, `ExamGaps`, `ExamExplainer`, `PreferenceExplainer` (unmet wishes of teachers), `ExamSolving` | `ExamSchedule` (solution), `Exam` (planning entity), `ExamSession`, `ExamSlot`, `ExamPlacement`, `TeacherPreference`, `IgnoredPreference`, `ExamViolation` |
| `settings` | `SettingsResource` | `SettingsStore` (Panache: `AppSettingRow`, `AppSettingRepository`) | — |
| `commons` | `ProblemMappers`, `SuccessStatus` with `SuccessStatusFilter` | — | — |

ArchUnit (`ArchitectureTest`) enforces the layout and the call directions, and keeps JPA classes out of `entity` packages: JPA entities (`*Row`) and Panache repositories live in `control` and map to the domain records ([ADR 0007](../decisions/0007-hibernate-panache.md)).

## Decisions

See [all decisions](../decisions/README.md). The [flows](flows.md), the [database](database.md) and the C4 model (`model.c4`) show the target architecture; planned parts are marked.
