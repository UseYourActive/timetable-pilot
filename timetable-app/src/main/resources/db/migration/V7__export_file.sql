-- Finished exports (ADR 0009): one file per timetable and format, written by the exporters of the
-- export service when a planning-finished event arrives, served by the server's export endpoint.
CREATE TABLE export_file (
    id           UUID                     NOT NULL PRIMARY KEY,
    timetable_id UUID                     NOT NULL REFERENCES timetable (id) ON DELETE CASCADE,
    format       VARCHAR(20)              NOT NULL,
    media_type   VARCHAR(100)             NOT NULL,
    content      TEXT                     NOT NULL,
    created_at   TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT export_file_timetable_format_key UNIQUE (timetable_id, format)
);
