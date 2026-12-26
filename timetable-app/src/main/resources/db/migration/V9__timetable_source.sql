-- Re-solving (F2): a run can start from an existing timetable. It remembers which one, and once
-- solved how many classes it moved away from it. Pins are stored with the assignments in
-- timetable.solution ("pinned": true), so they need no column.
ALTER TABLE timetable
    ADD COLUMN source_timetable_id UUID REFERENCES timetable (id) ON DELETE SET NULL,
    ADD COLUMN moved_count         INTEGER;
