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

When a run is solved, the server saves the result and a `planning-finished` event to the `outbox_event` table in one transaction ([ADR 0009](../decisions/0009-export-service-and-event.md)): either both are stored or neither. A failed or interrupted run writes no event. The export service that reads the events is planned; until then the server renders HTML on request.

### The `planning-finished` event

One row of `outbox_event` per solved run. Other modules read it from the database; events stay there across restarts until a reader marks them handled.

| Column | Type | Meaning |
|---|---|---|
| `id` | UUID | Unique id of the event; a reader uses it to handle each event once. |
| `event_type` | VARCHAR(50) | `planning-finished`. Other types may follow. |
| `timetable_id` | UUID | The solved run (`timetable.id`); its status, score and assignments are in `timetable`. Deleting the run deletes its events. |
| `created_at` | TIMESTAMPTZ | When the event was written: the run's `finished_at`. |
| `state` | VARCHAR(20) | `PENDING` when written; `HANDLED` once a reader has handled it. |
| `handled_at` | TIMESTAMPTZ | When it was handled; empty while pending. |

A reader picks pending events oldest first (`where state = 'PENDING' order by created_at`, index `outbox_event_pending_idx`), handles them and sets `state = 'HANDLED'` and `handled_at` in the same transaction.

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
