-- iCalendar files of a solved exam schedule (F8, F12, ticket #258): one per student group and one per
-- examiner, written by the exam calendar exporter of the export service. The key is the same for every
-- run of the same kind of session (session kind, study form, group or examiner), so a subscription
-- address keeps showing the newest published schedule.
CREATE TABLE exam_calendar_file (
    id               UUID                     NOT NULL PRIMARY KEY,
    exam_schedule_id UUID                     NOT NULL REFERENCES exam_schedule (id) ON DELETE CASCADE,
    calendar_key     VARCHAR(100)             NOT NULL,
    name             VARCHAR(300)             NOT NULL,
    content          TEXT                     NOT NULL,
    created_at       TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT exam_calendar_file_schedule_key_key UNIQUE (exam_schedule_id, calendar_key)
);

CREATE INDEX exam_calendar_file_key_idx ON exam_calendar_file (calendar_key);
