-- Faculty numbers and their subgroup (F10, ticket #42), so a student finds the own timetable by
-- number. Only the number and the subgroup are kept, never a name or other student data. The group
-- is the subgroup key specialty|course|language|group|subgroup; an import replaces the whole list.
CREATE TABLE student (
    faculty_number VARCHAR(20)  NOT NULL PRIMARY KEY,
    group_key      VARCHAR(400) NOT NULL
);
