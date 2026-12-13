-- Room catalog: the perfokarta export has no room list, so the catalog is seeded (V2) and kept here.
CREATE TABLE room (
    id            VARCHAR(40)  NOT NULL PRIMARY KEY,
    room_type     VARCHAR(20)  NOT NULL,
    capacity      INTEGER      NOT NULL,
    has_projector BOOLEAN      NOT NULL,
    has_pc        BOOLEAN      NOT NULL,
    department    VARCHAR(20)
);

-- One imported perfokarta export. The source document is kept as-is; lessons are derived from it.
CREATE TABLE dataset (
    id          UUID                     NOT NULL PRIMARY KEY,
    name        VARCHAR(200)             NOT NULL,
    imported_at TIMESTAMP WITH TIME ZONE NOT NULL,
    source      JSONB                    NOT NULL,
    summary     JSONB                    NOT NULL
);

-- One solver run. The solution holds only the assignments (lesson id -> day, hour, room).
CREATE TABLE timetable (
    id                 UUID                     NOT NULL PRIMARY KEY,
    dataset_id         UUID                     NOT NULL REFERENCES dataset (id) ON DELETE CASCADE,
    status             VARCHAR(20)              NOT NULL,
    created_at         TIMESTAMP WITH TIME ZONE NOT NULL,
    finished_at        TIMESTAMP WITH TIME ZONE,
    time_limit_seconds INTEGER                  NOT NULL,
    lesson_count       INTEGER                  NOT NULL,
    score              VARCHAR(100),
    error              TEXT,
    solution           JSONB
);

CREATE INDEX timetable_dataset_idx ON timetable (dataset_id);
