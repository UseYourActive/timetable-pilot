-- The academic calendar (F6): holidays and other non-teaching days, single days and ranges, edited
-- by staff. Part-time planning, exams and calendar files read this one list. Overlaps are refused
-- by the server.
CREATE TABLE non_teaching_day (
    id        BIGSERIAL    PRIMARY KEY,
    name      VARCHAR(200) NOT NULL,
    first_day DATE         NOT NULL,
    last_day  DATE         NOT NULL,
    CONSTRAINT non_teaching_day_range CHECK (last_day >= first_day)
);

-- The Bulgarian public holidays of 2026 and 2027 (Labour Code, art. 154, with Orthodox Easter and
-- the moved days), as PublicHolidays computes them, so the list is not empty from the start.
INSERT INTO non_teaching_day (name, first_day, last_day) VALUES
    ('Нова година', DATE '2026-01-01', DATE '2026-01-01'),
    ('Ден на Освобождението на България', DATE '2026-03-03', DATE '2026-03-03'),
    ('Разпети петък', DATE '2026-04-10', DATE '2026-04-10'),
    ('Велика събота', DATE '2026-04-11', DATE '2026-04-11'),
    ('Великден', DATE '2026-04-12', DATE '2026-04-12'),
    ('Велики понеделник', DATE '2026-04-13', DATE '2026-04-13'),
    ('Ден на труда', DATE '2026-05-01', DATE '2026-05-01'),
    ('Гергьовден', DATE '2026-05-06', DATE '2026-05-06'),
    ('Ден на светите братя Кирил и Методий', DATE '2026-05-24', DATE '2026-05-24'),
    ('Почивен ден за Ден на светите братя Кирил и Методий', DATE '2026-05-25', DATE '2026-05-25'),
    ('Ден на Съединението', DATE '2026-09-06', DATE '2026-09-06'),
    ('Почивен ден за Ден на Съединението', DATE '2026-09-07', DATE '2026-09-07'),
    ('Ден на Независимостта', DATE '2026-09-22', DATE '2026-09-22'),
    ('Ден на народните будители', DATE '2026-11-01', DATE '2026-11-01'),
    ('Бъдни вечер', DATE '2026-12-24', DATE '2026-12-24'),
    ('Коледа', DATE '2026-12-25', DATE '2026-12-25'),
    ('Коледа', DATE '2026-12-26', DATE '2026-12-26'),
    ('Почивен ден за Коледа', DATE '2026-12-28', DATE '2026-12-28'),
    ('Нова година', DATE '2027-01-01', DATE '2027-01-01'),
    ('Ден на Освобождението на България', DATE '2027-03-03', DATE '2027-03-03'),
    ('Разпети петък', DATE '2027-04-30', DATE '2027-04-30'),
    ('Велика събота; Ден на труда', DATE '2027-05-01', DATE '2027-05-01'),
    ('Великден', DATE '2027-05-02', DATE '2027-05-02'),
    ('Велики понеделник', DATE '2027-05-03', DATE '2027-05-03'),
    ('Почивен ден за Ден на труда', DATE '2027-05-04', DATE '2027-05-04'),
    ('Гергьовден', DATE '2027-05-06', DATE '2027-05-06'),
    ('Ден на светите братя Кирил и Методий', DATE '2027-05-24', DATE '2027-05-24'),
    ('Ден на Съединението', DATE '2027-09-06', DATE '2027-09-06'),
    ('Ден на Независимостта', DATE '2027-09-22', DATE '2027-09-22'),
    ('Ден на народните будители', DATE '2027-11-01', DATE '2027-11-01'),
    ('Бъдни вечер', DATE '2027-12-24', DATE '2027-12-24'),
    ('Коледа', DATE '2027-12-25', DATE '2027-12-25'),
    ('Коледа', DATE '2027-12-26', DATE '2027-12-26'),
    ('Почивен ден за Коледа', DATE '2027-12-27', DATE '2027-12-27'),
    ('Почивен ден за Коледа', DATE '2027-12-28', DATE '2027-12-28');

-- Free part-time dates saved before this list existed become non-teaching days of their own.
INSERT INTO non_teaching_day (name, first_day, last_day)
SELECT 'Неучебен ден', d.day, d.day
FROM (SELECT DISTINCT trim(part)::date AS day
      FROM app_setting, regexp_split_to_table(value, ',') AS part
      WHERE setting_key = 'part-time-holidays' AND trim(part) <> '') AS d
WHERE NOT EXISTS (
    SELECT 1 FROM non_teaching_day n WHERE d.day BETWEEN n.first_day AND n.last_day);

DELETE FROM app_setting WHERE setting_key = 'part-time-holidays';
