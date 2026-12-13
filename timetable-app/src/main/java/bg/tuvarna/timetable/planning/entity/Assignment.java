package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;

/**
 * Where the solver put one class; the stored form of a solution.
 *
 * @param lessonId the class
 * @param day day
 * @param startHour first academic hour
 * @param roomId room
 */
public record Assignment(String lessonId, DayOfWeek day, int startHour, String roomId) {}
