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
    boolean confirmed
    boolean closed
    varchar closed_reason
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
    integer unassigned
    uuid replaced_timetable_id FK
  }
  app_setting {
    varchar setting_key PK
    text value
  }
  outbox_event {
    uuid id PK
    varchar event_type
    uuid timetable_id FK
    timestamp created_at
    varchar state
    timestamp handled_at
    uuid exam_schedule_id FK
    varchar request_id
    varchar trace_parent
    integer tries
    timestamp next_try_at
  }
  export_file {
    uuid id PK
    uuid timetable_id FK
    varchar format
    varchar media_type
    text content
    timestamp created_at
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
    integer version
    jsonb weekly_timetable
    uuid source_exam_schedule_id FK
    integer moved_count
  }
  calendar_file {
    uuid id PK
    uuid timetable_id FK
    varchar calendar_key
    varchar name
    text content
    timestamp created_at
  }
  student {
    varchar faculty_number PK
    varchar group_key
  }
  teacher_availability {
    varchar teacher_name
    varchar day
    integer hour
    varchar kind
  }
  non_teaching_day {
    bigserial id PK
    varchar name
    date first_day
    date last_day
  }
  exam_calendar_file {
    uuid id PK
    uuid exam_schedule_id FK
    varchar calendar_key
    varchar name
    text content
    timestamp created_at
  }
  lesson_cancellation {
    uuid id PK
    uuid dataset_id FK
    text lesson_id
    date cancelled_date
    integer start_hour
    timestamp created_at
    varchar created_by
  }
  lifted_commitment {
    varchar teacher_name
    varchar day
    varchar start_time
    varchar end_time
  }
  dataset ||--o{ timetable : has
  timetable ||--o{ outbox_event : has
  timetable ||--o{ export_file : has
  exam_session ||--o{ exam_schedule : has
  timetable ||--o{ calendar_file : has
  exam_schedule ||--o{ exam_calendar_file : has
  dataset ||--o{ lesson_cancellation : has
  timetable ||--o{ timetable : has
  exam_schedule ||--o{ outbox_event : has
  timetable ||--o{ timetable : has
  exam_schedule ||--o{ exam_schedule : has
```
