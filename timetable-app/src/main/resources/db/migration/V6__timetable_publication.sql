-- Publication of a solved timetable (F2, F14): DRAFT for staff, PUBLISHED for everyone, CANCELLED
-- when withdrawn (kept, but no longer listed). Empty while solving or after a failure. Who and when
-- for each step; the user is "unknown" until login exists.
ALTER TABLE timetable
    ADD COLUMN publication  VARCHAR(20),
    ADD COLUMN published_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN published_by VARCHAR(100),
    ADD COLUMN cancelled_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN cancelled_by VARCHAR(100);

-- Runs solved before this migration become drafts.
UPDATE timetable SET publication = 'DRAFT' WHERE status = 'SOLVED';

CREATE INDEX timetable_dataset_publication_idx ON timetable (dataset_id, publication);
