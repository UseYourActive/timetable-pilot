-- At most one published timetable per dataset and one published exam schedule per session (F2, F14,
-- open question P1). Two publishes at the same moment could leave two (#537): the newest stays, the
-- others are cancelled as a later publish cancels them, by the same user and at the same time.
UPDATE timetable older
SET publication = 'CANCELLED', cancelled_at = newest.published_at, cancelled_by = newest.published_by
FROM (SELECT DISTINCT ON (dataset_id) id, dataset_id, published_at, published_by
      FROM timetable
      WHERE publication = 'PUBLISHED'
      ORDER BY dataset_id, published_at DESC NULLS LAST, created_at DESC, id) newest
WHERE older.dataset_id = newest.dataset_id AND older.id <> newest.id AND older.publication = 'PUBLISHED';

UPDATE exam_schedule older
SET publication = 'CANCELLED', cancelled_at = newest.published_at, cancelled_by = newest.published_by
FROM (SELECT DISTINCT ON (session_id) id, session_id, published_at, published_by
      FROM exam_schedule
      WHERE publication = 'PUBLISHED'
      ORDER BY session_id, published_at DESC NULLS LAST, created_at DESC, id) newest
WHERE older.session_id = newest.session_id AND older.id <> newest.id AND older.publication = 'PUBLISHED';

CREATE UNIQUE INDEX timetable_one_published_idx ON timetable (dataset_id) WHERE publication = 'PUBLISHED';
CREATE UNIQUE INDEX exam_schedule_one_published_idx ON exam_schedule (session_id) WHERE publication = 'PUBLISHED';
