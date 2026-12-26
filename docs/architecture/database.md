# Database

Generated from the Flyway migrations by `tools/docs/generate.mjs`. Do not edit.

```mermaid
erDiagram
  room {
    varchar id PK
    varchar room_type
    integer capacity
    boolean has_projector
    boolean has_pc
    varchar department
  }
  dataset {
    uuid id PK
    varchar name
    timestamp imported_at
    jsonb source
    jsonb summary
  }
  timetable {
    uuid id PK
    uuid dataset_id FK
    varchar status
    timestamp created_at
    timestamp finished_at
    integer time_limit_seconds
    integer lesson_count
    varchar score
    text error
    jsonb solution
    varchar publication
    timestamp published_at
    varchar published_by
    timestamp cancelled_at
    varchar cancelled_by
    integer version
    uuid source_timetable_id FK
    integer moved_count
  }
  app_setting {
    varchar setting_key PK
    text value
  }
  exam_session {
    uuid id PK
    varchar name
    timestamp imported_at
    integer exam_count
    jsonb input
  }
  exam_schedule {
    uuid id PK
    uuid session_id FK
    varchar status
    timestamp created_at
    timestamp finished_at
    integer time_limit_seconds
    integer exam_count
    integer unassigned
    varchar score
    text error
    jsonb solution
    varchar publication
    timestamp published_at
    varchar published_by
    timestamp cancelled_at
    varchar cancelled_by
  }
  outbox_event {
    uuid id PK
    varchar event_type
    uuid timetable_id FK
    uuid exam_schedule_id FK
    timestamp created_at
    varchar state
    timestamp handled_at
  }
  export_file {
    uuid id PK
    uuid timetable_id FK
    varchar format
    varchar media_type
    text content
    timestamp created_at
  }
  dataset ||--o{ timetable : has
  timetable ||--o{ outbox_event : has
  timetable ||--o{ export_file : has
  timetable ||--o{ timetable : has
  exam_session ||--o{ exam_schedule : has
  exam_schedule ||--o{ outbox_event : has
```
