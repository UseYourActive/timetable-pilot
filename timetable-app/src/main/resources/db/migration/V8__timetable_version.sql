-- Version of a timetable's stored solution (F2, F15): grows by one with every class moved by hand
-- and saved, so a save based on an older version is refused (409) instead of overwriting the
-- change of another editor. Solver runs start at 0.
ALTER TABLE timetable
    ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
