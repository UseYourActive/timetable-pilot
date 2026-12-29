-- Staff correct the seeded rooms (ADR 0002). confirmed: a person has checked the values of the room.
-- closed: new weekly and exam runs do not use the room; stored timetables keep their classes in it.
-- closed_reason: why it is closed, only for a closed room.
ALTER TABLE room ADD COLUMN confirmed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE room ADD COLUMN closed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE room ADD COLUMN closed_reason VARCHAR(200);
