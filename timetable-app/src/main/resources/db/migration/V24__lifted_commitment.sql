-- The weekly commitments of teachers that staff decided are none („Не е заетост“, F6): a row means
-- that the commitment at exactly these hours does not block the teacher. Kept by teacher name, day
-- and hours (HH:mm), as in the perfokarta export, so a new import keeps the decision.
CREATE TABLE lifted_commitment (
    teacher_name VARCHAR(200) NOT NULL,
    day          VARCHAR(10)  NOT NULL,
    start_time   VARCHAR(5)   NOT NULL,
    end_time     VARCHAR(5)   NOT NULL,
    PRIMARY KEY (teacher_name, day, start_time, end_time)
);
