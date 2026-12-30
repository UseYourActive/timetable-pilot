-- The published timetable that a publish replaced (F2, F14, #894), so visitors learn where a moved
-- class was before. Empty for a draft, when nothing of the dataset was published at that moment, and
-- for every timetable published before this column: which one it replaced is not known.
ALTER TABLE timetable
    ADD COLUMN replaced_timetable_id UUID REFERENCES timetable (id) ON DELETE SET NULL;
