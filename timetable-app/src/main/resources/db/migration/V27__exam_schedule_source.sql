-- An exam run can start from a solved schedule of the same session (F2, #951). It remembers which
-- one, and once solved how many exams are at another date, hour or room than there. Both are empty
-- for a fresh run and for the runs from before this migration.
ALTER TABLE exam_schedule
    ADD COLUMN source_exam_schedule_id UUID REFERENCES exam_schedule (id) ON DELETE SET NULL,
    ADD COLUMN moved_count             INTEGER;
