-- iCalendar files (F12, ticket #40): one per group and per teacher of a finished run, written by the
-- calendar exporter of the export service. The key is the same in every run of the same data, so the
-- subscription address /api/calendars/{key} serves the newest published run's file.
CREATE TABLE calendar_file (
    id           UUID                     NOT NULL PRIMARY KEY,
    timetable_id UUID                     NOT NULL REFERENCES timetable (id) ON DELETE CASCADE,
    calendar_key VARCHAR(100)             NOT NULL,
    name         VARCHAR(300)             NOT NULL,
    content      TEXT                     NOT NULL,
    created_at   TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT calendar_file_timetable_key_key UNIQUE (timetable_id, calendar_key)
);

CREATE INDEX calendar_file_key_idx ON calendar_file (calendar_key);
