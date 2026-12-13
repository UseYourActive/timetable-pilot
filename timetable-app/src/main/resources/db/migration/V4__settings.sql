-- Settings edited in the UI (key -> value). term-start-date: first teaching day of the semester.
CREATE TABLE app_setting (
    setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
    value       TEXT         NOT NULL
);
