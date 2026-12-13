package bg.tuvarna.timetable.datasets.entity;

import bg.tuvarna.timetable.planning.entity.LessonType;

/**
 * Classes of one discipline that run every other week (resource {@code biweekly-disciplines.csv}).
 *
 * @param specialty specialty name as in the export
 * @param course year of study
 * @param discipline discipline name as in the export
 * @param type the kind of class it applies to
 */
public record BiweeklyRule(String specialty, int course, String discipline, LessonType type) {}
