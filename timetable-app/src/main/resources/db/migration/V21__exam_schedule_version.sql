-- Version of an exam schedule's stored placements (F2, F8, F15): grows by one with every exam moved
-- by hand and saved, so a save based on an older version is refused (409) instead of overwriting the
-- change of another editor. Solver runs start at 0, and so do the schedules stored before.
ALTER TABLE exam_schedule
    ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
