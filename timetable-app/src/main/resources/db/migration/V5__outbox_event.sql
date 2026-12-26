-- Outbox (ADR 0009): events written in the transaction of the result they announce, read later by
-- other modules such as the export service. state: PENDING until a reader has handled it, then HANDLED.
CREATE TABLE outbox_event (
    id           UUID                     NOT NULL PRIMARY KEY,
    event_type   VARCHAR(50)              NOT NULL,
    timetable_id UUID                     NOT NULL REFERENCES timetable (id) ON DELETE CASCADE,
    created_at   TIMESTAMP WITH TIME ZONE NOT NULL,
    state        VARCHAR(20)              NOT NULL,
    handled_at   TIMESTAMP WITH TIME ZONE
);

CREATE INDEX outbox_event_pending_idx ON outbox_event (state, created_at);
CREATE INDEX outbox_event_timetable_idx ON outbox_event (timetable_id);
