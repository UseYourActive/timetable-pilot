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

The server writes the result and a `planning-finished` event in one transaction; the export service claims it and
calls every exporter on its own. Diagram and event table: [flows, "From generation to export"](flows.md#from-generation-to-export).
Decision: [ADR 0009](../decisions/0009-export-service-and-event.md).

## Editing, pinning and re-solving (F2, F15)

[Moving a class by hand](flows.md#moving-a-class-by-hand-f2-f15) and
[pinning classes and re-solving](flows.md#pinning-classes-and-re-solving-f2) show the checks and the new score.
The [life of a timetable](flows.md#life-of-a-timetable) shows draft, published and cancelled.

## Exam schedules (F8, F9)

[Exam schedules through the API](flows.md#exam-schedules-through-the-api-f8-f13-f14-f15).
Decision: [ADR 0012](../decisions/0012-exam-planning-model.md).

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
