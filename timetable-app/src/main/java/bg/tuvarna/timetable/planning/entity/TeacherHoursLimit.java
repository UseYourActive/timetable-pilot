package bg.tuvarna.timetable.planning.entity;

/**
 * The most academic hours of weekly classes a teacher should have on one day (R20, #996). A problem
 * fact of the timetable, so the rule reads it instead of a constant.
 *
 * @param hours the limit of every teacher
 */
public record TeacherHoursLimit(int hours) {

  /** The longest teacher day in the official timetable of one semester; no written rule. */
  public static final int DEFAULT_HOURS = 8;

  /** The limit when nothing is set. */
  public static final TeacherHoursLimit DEFAULT = new TeacherHoursLimit(DEFAULT_HOURS);

  public TeacherHoursLimit {
    if (hours < 1) {
      throw new IllegalArgumentException(
          "timetable.daily-hours.teacher-limit must be at least 1: " + hours);
    }
  }
}
