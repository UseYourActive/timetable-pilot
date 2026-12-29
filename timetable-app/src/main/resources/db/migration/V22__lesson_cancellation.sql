-- A weekly class that is not held on one date (F2, #886). It belongs to the dataset, not to a run:
-- class ids are the same in every run of a dataset, so a corrected timetable finds the record.
-- start_hour is the first academic hour of the class when it was recorded; when the class has
-- another hour in a later timetable, the record no longer applies to it.
CREATE TABLE lesson_cancellation (
    id             UUID                     NOT NULL PRIMARY KEY,
    dataset_id     UUID                     NOT NULL REFERENCES dataset (id) ON DELETE CASCADE,
    lesson_id      TEXT                     NOT NULL,
    cancelled_date DATE                     NOT NULL,
    start_hour     INTEGER                  NOT NULL,
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    created_by     VARCHAR(100)             NOT NULL,
    CONSTRAINT lesson_cancellation_once UNIQUE (dataset_id, lesson_id, cancelled_date)
);
