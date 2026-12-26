package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;

/**
 * Where the solver put one class; the stored form of a solution.
 *
 * @param lessonId the class
 * @param day day
 * @param startHour first academic hour
 * @param roomId room
 * @param pinned fixed by staff; a re-solve keeps it where it is (F2)
 * @param date the date of a part-time class (R9); empty for a weekly class
 */
public record Assignment(
    String lessonId,
    DayOfWeek day,
    int startHour,
    String roomId,
    boolean pinned,
    @Nullable LocalDate date) {

  /** A weekly class. */
  public Assignment(String lessonId, DayOfWeek day, int startHour, String roomId, boolean pinned) {
    this(lessonId, day, startHour, roomId, pinned, null);
  }

  /** The timeslot the class starts in. */
  public Timeslot timeslot() {
    return date == null ? new Timeslot(day, startHour) : Timeslot.on(date, startHour);
  }

  /** A class the solver may move. */
  public Assignment(String lessonId, DayOfWeek day, int startHour, String roomId) {
    this(lessonId, day, startHour, roomId, false);
  }
}
