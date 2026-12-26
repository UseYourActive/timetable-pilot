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
  Export->>DB: Claim event (FOR UPDATE SKIP LOCKED)
  Export->>Server: GET sheets and time grid
  Export->>DB: Save HTML file, mark event handled
  Client->>Server: Get timetable
  Server-->>Client: JSON
```

When a run is solved, the server saves the result and a `planning-finished` event to the `outbox_event` table in one transaction ([ADR 0009](../decisions/0009-export-service-and-event.md)): either both are stored or neither. A failed or interrupted run writes no event. The export service (`timetable-export`, its own container) claims each event with `FOR UPDATE SKIP LOCKED`, so with several instances one event is handled once; it fires a CDI `PlanningFinished` event, calls every exporter on its own, each in its own transaction (one that fails, also in the database, is rolled back and logged, the others still run), stores each file in `export_file` and marks the event `HANDLED`. `GET /api/timetables/{id}/export` without a filter serves the stored HTML file; with a filter, or before the file exists, the server renders it on request.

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

`Solving` and `Failed` are the solver states (`status` of a run). A solved run starts as a draft; the publication state is the `publication` column of `timetable` (migration `V6`), checked by the domain class `planning/entity/Publication.java`. Only two steps exist:

| Step | Endpoint | From | To | Records |
|---|---|---|---|---|
| publish | `POST /api/timetables/{id}/publish` | `DRAFT` | `PUBLISHED` | `published_at`, `published_by` |
| cancel | `POST /api/timetables/{id}/cancel` | `PUBLISHED` | `CANCELLED` | `cancelled_at`, `cancelled_by` |

Any other step, and any step on a run that is solving or has failed, is refused with 409 and changes nothing. Until login exists the user is recorded as `unknown`.

- **One published timetable per dataset.** Publishing a draft cancels the timetable of the same dataset that was published before, in the same transaction and with the same user and time.
- **Cancelled is kept.** A cancelled timetable is left out of `GET /api/timetables` (the public list) unless `includeCancelled=true` is given; it can still be opened by its id, with its sheets and export.
- Runs solved before `V6` became drafts.

Editing is planned in milestone M2; roles for publishing come with the access rules.
