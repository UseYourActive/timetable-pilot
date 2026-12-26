-- When a teacher cannot (UNAVAILABLE) or would rather not (UNWANTED) or would like to (PREFERRED)
-- teach, entered by staff per weekday and academic hour (F6). Kept by teacher name, as in the
-- perfokarta export, so a new import keeps the entries.
CREATE TABLE teacher_availability (
    teacher_name VARCHAR(200) NOT NULL,
    day          VARCHAR(10)  NOT NULL,
    hour         INTEGER      NOT NULL,
    kind         VARCHAR(12)  NOT NULL,
    PRIMARY KEY (teacher_name, day, hour)
);
