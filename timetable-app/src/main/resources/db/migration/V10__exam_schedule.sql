-- Exam planning (F8, ADR 0012). One imported exam session document, kept as-is (ADR 0003).
CREATE TABLE exam_session (
    id          UUID                     NOT NULL PRIMARY KEY,
    name        VARCHAR(200)             NOT NULL,
    imported_at TIMESTAMP WITH TIME ZONE NOT NULL,
    exam_count  INTEGER                  NOT NULL,
    input       JSONB                    NOT NULL
);

-- One exam solver run. The solution holds only the assignments (exam id -> date, start, room).
-- Publication as for weekly timetables (F14): DRAFT, PUBLISHED or CANCELLED once solved.
CREATE TABLE exam_schedule (
    id                 UUID                     NOT NULL PRIMARY KEY,
    session_id         UUID                     NOT NULL REFERENCES exam_session (id) ON DELETE CASCADE,
    status             VARCHAR(20)              NOT NULL,
    created_at         TIMESTAMP WITH TIME ZONE NOT NULL,
    finished_at        TIMESTAMP WITH TIME ZONE,
    time_limit_seconds INTEGER                  NOT NULL,
    exam_count         INTEGER                  NOT NULL,
    unassigned         INTEGER                  NOT NULL,
    score              VARCHAR(100),
    error              TEXT,
    solution           JSONB,
    publication        VARCHAR(20),
    published_at       TIMESTAMP WITH TIME ZONE,
    published_by       VARCHAR(100),
    cancelled_at       TIMESTAMP WITH TIME ZONE,
    cancelled_by       VARCHAR(100)
);

CREATE INDEX exam_schedule_session_publication_idx ON exam_schedule (session_id, publication);

-- The outbox (ADR 0009) also announces solved exam schedules, with their own event type. An event
-- is about exactly one weekly timetable or one exam schedule.
ALTER TABLE outbox_event
    ALTER COLUMN timetable_id DROP NOT NULL,
    ADD COLUMN exam_schedule_id UUID REFERENCES exam_schedule (id) ON DELETE CASCADE,
    ADD CONSTRAINT outbox_event_one_subject
        CHECK ((timetable_id IS NULL) <> (exam_schedule_id IS NULL));

CREATE INDEX outbox_event_exam_schedule_idx ON outbox_event (exam_schedule_id);
