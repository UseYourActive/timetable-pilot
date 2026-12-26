package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;

/**
 * Where the solver put one class; the stored form of a solution.
 *
 * @param lessonId the class
 * @param day day
 * @param startHour first academic hour
 * @param roomId room
 * @param pinned fixed by staff; a re-solve keeps it where it is (F2)
 */
public record Assignment(
    String lessonId, DayOfWeek day, int startHour, String roomId, boolean pinned) {

  /** A class the solver may move. */
  public Assignment(String lessonId, DayOfWeek day, int startHour, String roomId) {
    this(lessonId, day, startHour, roomId, false);
  }
}
