# 5. Building blocks

## Level 1: containers

LikeC4 view: [Containers](https://useyouractive.github.io/timetable-pilot/c4/#/view/containers/). Every container is one service of [`compose.yaml`](../../compose.yaml).

```mermaid
flowchart LR
  client[client<br/>React, MUI, nginx] -->|REST /api| server[server<br/>Quarkus]
  client -->|/auth| auth[auth<br/>Quarkus]
  auth --> keycloak[keycloak<br/>Keycloak 26]
  keycloak --> keycloakDb[(keycloak-db)]
  server --> db[(db<br/>PostgreSQL)]
  server -->|checks tokens| keycloak
  export[export<br/>Quarkus] -->|claims events, stores files| db
  export -->|client token| keycloak
  export -->|reads sheets and time grid| server
  prometheus[prometheus<br/>Prometheus 3, profile monitoring] -->|scrapes /q/metrics| server
  grafana[grafana<br/>Grafana, profile monitoring] -->|queries| prometheus
  grafana -->|queries logs| loki[loki<br/>Loki 3, profile monitoring]
  collector[collector<br/>OpenTelemetry Collector, profile monitoring] -->|JSON log lines| loki
  server -->|traces| collector
  export -->|traces| collector
  auth -->|traces| collector
  collector -->|traces| tempo[tempo<br/>Tempo 2, profile monitoring]
  grafana -->|queries traces| tempo
  prometheus -->|scrapes the management port| keycloak
  prometheus --> dbExporter[db-exporter<br/>postgres_exporter, profile monitoring] -->|reads statistics| db
  prometheus --> keycloakDbExporter[keycloak-db-exporter<br/>postgres_exporter, profile monitoring] -->|reads statistics| keycloakDb
  statisticsUser[statistics-user<br/>script, profile monitoring] -->|creates the user of the exporters| db
  statisticsUser --> keycloakDb
```

| Compose service | Maven or npm module | Task | Decision |
| --- | --- | --- | --- |
| `client` | `frontend` | Web pages; nginx passes `/api`, `/q` and `/auth` on | [ADR 0004](../decisions/0004-frontend-stack.md) |
| `server` | `timetable-app` (with `timetable-api`, `timetable-render`) | REST API, import, planning of timetables and exams, storage | [ADR 0008](../decisions/0008-constraints-as-strategies.md), [ADR 0012](../decisions/0012-exam-planning-model.md) |
| `export` | `timetable-export` (with `timetable-render`) | Writes HTML and iCalendar files when a planning run has finished | [ADR 0009](../decisions/0009-export-service-and-event.md) |
| `auth` | `timetable-auth` | Login, refresh, logout, role assignment | [ADR 0010](../decisions/0010-auth-service.md) |
| `keycloak` | realm in `keycloak/realm` | Accounts, roles, tokens | [ADR 0010](../decisions/0010-auth-service.md) |
| `keycloak-db` | — | Keycloak's own database | — |
| `db` | migrations in `timetable-app/src/main/resources/db/migration` | Input data, timetables, exam schedules, events, files ([database](database.md)) | [ADR 0003](../decisions/0003-store-assignments-not-solutions.md) |
| `prometheus` | settings in `monitoring/prometheus` | Collects the numbers of the server; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `grafana` | data source in `monitoring/grafana/provisioning` | Dashboards over Prometheus, log search over Loki; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `loki` | settings in `monitoring/loki` | Keeps the JSON log lines of the services 7 days; search by request number; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `collector` | settings in `monitoring/collector` | Reads the Docker log files of the services and sends the JSON lines to Loki; passes the traces of `server`, `export` and `auth` on to Tempo; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `tempo` | settings in `monitoring/tempo` | Keeps the traces of the services 3 days; a trace links to its log lines in Loki; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `statistics-user` | script in `monitoring/postgres` | Creates the database user of the exporters, who may read statistics and no table, and ends; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `db-exporter` | — | Size, connections and slowest queries of `db` for Prometheus; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |
| `keycloak-db-exporter` | — | Size and connections of `keycloak-db` for Prometheus; only with the profile `monitoring` | [ADR 0018](../decisions/0018-monitoring-stack.md) |

Three modules are libraries, not containers: `timetable-api` (the OpenAPI contract, generates the JAX-RS interfaces and
DTOs), `timetable-render` (`HtmlRenderer`, the official sheet layout shared by the server and the export service, and
`ExamHtmlRenderer`, the layout of the official exam pages with its input `ExamDocument`, used by the server only) and
`timetable-requests` (`RequestNumber` and `RequestNumberFilter`, the request number of the server, the export service and
the authentication service, found by Quarkus through its `META-INF/beans.xml`).
`timetable-it` holds the integration tests.

## Level 2: server

LikeC4 view: [Server components](https://useyouractive.github.io/timetable-pilot/c4/#/view/server/). Every component has the packages `boundary`, `control` and `entity`
under `bg.tuvarna.timetable.<component>`.

### Server

| Component | boundary | control | entity |
| --- | --- | --- | --- |
| `datasets` | `DatasetsResource` | `DatasetService`, `ChangedRoomsObserver` (drops the kept imports when a room changes), `DatasetStore` (Panache: `DatasetRow`, `DatasetListing` projection, `DatasetRepository`), `LessonAssembler`, `RoomNames`, `WeekRanges`, `GroupLabels`, `Memberships`, `ReferenceTables` (specialties, biweekly disciplines), `ImportConfig` | `ImportResult`, `WeeklyCommitment` (a commitment with its notes, for staff), `ImportSettings`, `ImportCounts`, `CourseProjectItem`, `DatasetInfo`, `SpecialtyInfo`, `RoomRequest`, `BiweeklyRule` |
| `planning` | `TimetablesResource`, `RoomsResource`, `GridResource`, `CalendarsResource`, `LessonCancellationsResource`, `TeachersResource`, `PlanningProblemMappers` | `TimetableService`, `TimetableStore` (Panache: `TimetableRow`, `TimetableListing` for reading runs without their solution, `TimetableRepository`, `OutboxEventRow`, `OutboxEventRepository`), `ChangedDatesObserver` (writes the events after changed dates and after a class is recorded as not held on a date), `RoomCatalog` (reads and corrects the rooms; Panache: `RoomRow`, `RoomRepository`), `TimetableConstraintProvider` (collects the `PlanningConstraint` classes in `control.constraints`, one per rule, [ADR 0008](../decisions/0008-constraints-as-strategies.md)), `DayLoad`, `ConstraintWeights`, `ConstraintConfig`, `ProblemBuilder`, `Feasibility` (checks before solving), `ViolationExplainer`, `PartTimeCapacity`, `Assignments`, `Moves` and `Pins` (editing by hand), `Substitutions` (dated absences), `LessonCancellationService`, `LessonCancellations` and `LessonCancellationStore` (Panache: `LessonCancellationRow`, `LessonCancellationRepository`; weekly classes not held on one date, #886), `AvailabilityStore` (Panache: `TeacherAvailabilityRow`, `TeacherAvailabilityRepository`), `TeacherCommitments` and `LiftedCommitmentStore` (Panache: `LiftedCommitmentRow`, `LiftedCommitmentRepository`; the decisions „Не е заетост“, #899), `SheetCache` (the unfiltered sheets of an ended run, built once per version and kept in memory for search and reading, #423) | `Lesson` (planning entity), `Timetable` (solution), `LessonSpec`, `TimeGrid`, `Timeslot`, `TermCalendar`, `WeekSet`, `StudentGroup`, `Teacher`, `Room`, `CatalogRoom`, `RoomUpdate`, `RoomsChanged` (CDI event when a room changes; drops the kept imports and sheets), `Rule`, `Publication`, `OutboxEvent`, `Move`, `Substitution`, `DatedAbsence`, `LiftedCommitment`, `LessonCancellation`, `CancelledLesson` |
| `export` | — (served by `TimetablesResource` and `CalendarsResource`) | `SheetBuilder`, `SheetLayout`, `Names`, `ExportFileStore` (Panache: `ExportFileRow`, `ExportFileRepository`; the HTML files of the export service), `CalendarFileStore` (Panache: `CalendarFileRow`, `CalendarFileRepository`; its iCalendar files); `HtmlRenderer` is in the module `timetable-render`, shared with the export service | `Sheet`, `SheetEntry`, `SheetDay`, `SheetRow`, `SheetCell`, `SheetFilter`, `ExportFile`, `CalendarFile` |
| `exams` ([ADR 0012](../decisions/0012-exam-planning-model.md)) | `ExamSchedulesResource` | `ExamService`, `ExamScheduleService`, `ExamStore` (Panache: `ExamSessionRow`, `ExamScheduleRow`, `ExamEventRow` and their repositories; `ExamScheduleListing` for runs without their solution), `ExamProblemBuilder`, `ExamSessionInput`, `ExamPlacements`, `ExamDocuments` (the tables of the HTML export, rendered by `ExamHtmlRenderer` of `timetable-render`), `OfficialExams` (the official schedules as input), `ExamProposals` (exams proposed from the lectures of a dataset, with `ExamProposal`), `ExamConstraintProvider` (one class per rule in `control.constraints`), `ExamConstraintWeights`, `ExamGaps`, `ExamExplainer`, `PreferenceExplainer` (unmet wishes of teachers), `PublishedTimetables` (the weekly timetable published last), `UsedTimetable` (what a run stores of it), `ExamSolving` | `ExamSchedule` (solution), `Exam` (planning entity), `ExamSession`, `ExamSlot`, `ExamPlacement`, `TeacherPreference`, `IgnoredPreference`, `ExamViolation`, `WeeklyCheck`, `Semester` |
| `students` (F10) | — (served by `StudentsResource` in `planning`) | `StudentStore` (Panache: `StudentRow`, `StudentRepository`), `StudentTimetables` (the own published sheet of a faculty number), `StudentExamLookup` (the own exams of a faculty number), `PublishedExams` (keeps the published exam schedules in memory for it), `LookupLimiter` (rate limit of the public lookup) | `Student`, `StudentList`, `StudentSheets` |
| `settings` | `SettingsResource`, `AcademicCalendarResource`, `TermResource` (public `GET /api/term`: term start, teaching weeks, named non-teaching days), `NonTeachingDays` (DTO mapping) | `SettingsStore`, `CalendarStore` (Panache: `AppSettingRow`, `AppSettingRepository`, `NonTeachingDayRow`, `NonTeachingDayRepository`) | `AcademicCalendar`, `NonTeachingDay`, `PublicHolidays`, `SettingsChanged` (CDI event when saved dates change; drops the kept sheets and has the export files written again) |
| `commons` | `ProblemMappers`, `Roles`, `SuccessStatus` with `SuccessStatusFilter` | `SaveLock` (saves that replace a whole list, or store the same decision, run one after the other), `DiskSpace` (metric) | — |

ArchUnit (`ArchitectureTest`) enforces the layout and the call directions, and keeps JPA classes out of `entity` packages: JPA entities (`*Row`) and Panache repositories live in `control` and map to the domain records ([ADR 0007](../decisions/0007-hibernate-panache.md)).


## Level 2: export service

LikeC4 view: [Export service components](https://useyouractive.github.io/timetable-pilot/c4/#/view/exportService/).

| Component | boundary | control | entity |
| --- | --- | --- | --- |
| `outbox` | `OutboxPoller` (scheduled) | `OutboxClaimer` (`FOR UPDATE SKIP LOCKED`), `RetryPolicy` (waits between tries) | `PlanningFinished` (CDI event), `ExportFailures` |
| `export` | — | `ExportDispatcher`, `Exporter` (one per format), `HtmlExporter`, `ExportFileWriter`, `CalendarExporter`, `CalendarBuilder`, `CalendarFileWriter`, `ServerClient` | `ExportFile`, `CalendarFile`, `TeachingCalendar` |

## Level 2: authentication service

LikeC4 view: [Authentication service components](https://useyouractive.github.io/timetable-pilot/c4/#/view/authService/).

| Component | boundary | control | entity |
| --- | --- | --- | --- |
| `session` | `SessionResource` | `KeycloakSessions`, `KeycloakTokenClient`, `LoginAttemptLimiter` | `Tokens`, `InvalidCredentials`, `KeycloakUnavailable` |
| `roles` | `RolesResource` | `RoleAssignments`, `KeycloakAdminClient` | — |
| `commons` | `Problems` | — | — |
