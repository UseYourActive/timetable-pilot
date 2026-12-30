# 6. Runtime

The main scenarios. More detail, with the states of a timetable, is in [flows and states](flows.md); the containers
are those of the [Containers](https://useyouractive.github.io/timetable-pilot/c4/#/view/containers/) view.

## Import and generation (F1, F13)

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

Before solving, `Feasibility` checks the problem (for example a class without any fitting room) and reports findings;
the import already reports rule warnings ([spec](../spec.md)).

## Planning finished and export (F12)

The server writes the result, a move by hand, changed dates (#543) or a class not held on a date (#887) and the `planning-finished` events in one transaction; the export service claims it and
calls every exporter on its own. Diagram and event table: [flows, "From generation to export"](flows.md#from-generation-to-export).
Decision: [ADR 0009](../decisions/0009-export-service-and-event.md).

## Search and reading a timetable (F10, F11)

`GET /api/timetables/{id}/sheets`, `/filters`, the filtered `/export` and `GET /api/students/{facultyNumber}/timetable`
first read the run and check the access rules (a draft, a cancelled or a missing timetable stays 401 for anonymous
visitors). They then ask `SheetCache` for the unfiltered sheets of the run and only filter them:

1. A run that is **solving** is built from its live best solution on every request and never kept.
2. Otherwise the cache answers from memory when its entry was built for the same version, status and publication state.
3. A missing or outdated entry is built once: the problem of the dataset with the stored assignments applied,
   without a score calculation (`TimetableService.assignments`), then `SheetBuilder` and `RoomSheets`, and the dates on which
   classes are not held (`CancelledDates`). For a published run that replaced another one the build also reads the
   assignments of that one, compares the two (`TimetableChanges.compare`) and puts the earlier place on the entries of the
   moved classes (`EarlierPlaces`, #894); reading from memory compares nothing. Parallel requests for it wait for
   that one build. Each build raises `timetable_sheets_built_total`.
4. Publishing and cancelling drop the entry; saving the first teaching day, the part-time period or the academic calendar
   fires `SettingsChanged` when a value changes and drops all entries after the commit; a corrected, closed or reopened
   room does the same with `RoomsChanged`, which also makes `DatasetService` forget the imports it keeps (#891).
   Recording or withdrawing that a class is not held on a date fires `CancellationsChanged` and drops the entries of that
   dataset only, after the commit (#887). At most `timetable.sheets.cache-size` runs (default 8)
   are kept; the least recently read goes first.

## Editing, pinning and re-solving (F2, F15)

[Moving a class by hand](flows.md#moving-a-class-by-hand-f2-f15) and
[pinning classes and re-solving](flows.md#pinning-classes-and-re-solving-f2) show the checks and the new score.
The [life of a timetable](flows.md#life-of-a-timetable) shows draft, published and cancelled.

## Exam schedules (F8, F9)

[Exam schedules through the API](flows.md#exam-schedules-through-the-api-f8-f13-f14-f15).
Decision: [ADR 0012](../decisions/0012-exam-planning-model.md).

`GET /api/students/{facultyNumber}/exams` reads every published exam schedule, so `PublishedExams` keeps them in memory
(#970):

1. Each lookup of a listed student reads from the database which runs are published. Runs that are no longer among them,
   because they were cancelled or replaced by a newer schedule of the session, are forgotten.
2. A published run that is not kept in its current version is built once: the session document with the stored places
   (`ExamScheduleService.placements`), without a score and without the weekly classes. Parallel lookups wait for that one
   build; a failed build is not kept. Each build raises `timetable_published_exams_built_total`.
3. The number of kept runs has no limit of its own, because every lookup reads all of them. After a restart the first
   lookup builds them all.
4. The calendars are read from the database every time and only for schedules with an exam of the student, because the
   export service writes them after the schedule.

## Login and a protected call (F14)

```mermaid
sequenceDiagram
  actor Staff
  participant Client as client (nginx)
  participant Auth as auth
  participant KC as keycloak
  participant Server as server
  Staff->>Client: user name and password
  Client->>Auth: POST /auth/login
  Auth->>KC: password grant (client timetable-auth)
  KC-->>Auth: access and refresh token
  Auth-->>Client: access token; refresh token in an HttpOnly cookie
  Client->>Server: POST /api/timetables, Authorization: Bearer
  Server->>Server: check signature, audience timetable-api, role staff
  Server-->>Client: 202 Accepted
  Client->>Auth: POST /auth/refresh (cookie), when the token expires
```

Failed logins are limited per user name and per address (`LoginAttemptLimiter`, `429`); a name locked from other addresses still lets an administrator in (ADR 0010). The rules per endpoint are in
[access](access.md); decision [ADR 0010](../decisions/0010-auth-service.md), target [Q004](../quality/Q004-access-control.md).

## Calendar subscription (F12)

```mermaid
sequenceDiagram
  participant Cal as Calendar app
  participant Client as client (nginx)
  participant Server as server
  participant DB as db
  Cal->>Client: GET /api/calendars/{key}
  Client->>Server: forwards /api
  Server->>DB: newest published timetable with this key
  Server-->>Cal: text/calendar (RFC 5545)
