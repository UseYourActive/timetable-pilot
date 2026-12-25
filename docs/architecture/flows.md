# Flows and states

## From generation to export

```mermaid
sequenceDiagram
  actor Staff
  participant Client
  participant Server
  participant DB as PostgreSQL
  participant Export as Export service
  Staff->>Client: Generate
  Client->>Server: POST /api/timetables
  Server->>DB: Load data
  Server->>Server: Solve in the background
  Server->>DB: Save result + event
  Export->>DB: Pick up event
  Export->>DB: Save HTML and iCalendar
  Client->>Server: Get timetable
  Server-->>Client: JSON
```

The event and the export service are planned ([ADR 0009](../decisions/0009-export-service-and-event.md)). Today the server renders HTML on request.

## Life of a timetable

```mermaid
stateDiagram-v2
  [*] --> Solving
  Solving --> Draft: solved
  Solving --> Failed: error
  Draft --> Draft: edit
  Draft --> Published: publish
  Published --> Cancelled: cancel
  Cancelled --> [*]
  Failed --> [*]
```

Editing, publishing and cancelling are planned in milestones M2 and M3.
