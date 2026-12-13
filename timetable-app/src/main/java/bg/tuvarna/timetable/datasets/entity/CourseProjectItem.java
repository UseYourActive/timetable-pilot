package bg.tuvarna.timetable.datasets.entity;

/**
 * A course project: kept in the data and listed separately, not placed in the weekly grid.
 *
 * @param teacherName teacher
 * @param discipline discipline
 * @param specialty specialty
 * @param course year of study
 * @param group group label as written, such as "1а"
 * @param language teaching language
 * @param room room text as written
 * @param weeks weeks as written
 */
public record CourseProjectItem(
    String teacherName,
    String discipline,
    String specialty,
    int course,
    String group,
    String language,
    String room,
    String weeks) {}
