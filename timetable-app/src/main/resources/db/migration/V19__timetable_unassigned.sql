-- Classes of a run without a time or room (F1, F15), written when the run ends and with every change
-- saved by hand, so a run stopped early is not taken for a complete timetable.
ALTER TABLE timetable
    ADD COLUMN unassigned INTEGER NOT NULL DEFAULT 0;

-- Runs from before this column: "solution" lists only the placed classes. A run that failed or was
-- cut off has none, so all its classes are unplaced.
UPDATE timetable
SET unassigned = GREATEST(
        lesson_count
            - CASE WHEN jsonb_typeof(solution) = 'array' THEN jsonb_array_length(solution) ELSE 0 END,
        0);
