-- The published weekly timetable an exam run was planned around (E17, E18, ticket #903): its id, the name of
-- its import, when it was published, its classes on the exam days, each once with its dates, and the
-- examiners who were not checked. A document without an id says that no timetable was published. NULL: a run
-- from before this column. No foreign key: the document stays readable without the timetable.
ALTER TABLE exam_schedule ADD COLUMN weekly_timetable JSONB;
