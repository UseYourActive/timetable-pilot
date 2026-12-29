package bg.tuvarna.timetable.planning.entity;

import java.time.LocalDate;

/**
 * A class that needs a substitute teacher on one date, or an absence that hits no class.
 *
 * @param absence the teacher's absence
 * @param teacherName the absent teacher
 * @param week teaching week of the date (0 when the date is outside the term, where only a
 *     part-time class can be hit)
 * @param lesson the class to cover; null when the absence hits no class
 * @param cancelled whether the class is recorded as not held on the date
 */
public record Substitution(
    DatedAbsence absence,
    String teacherName,
    int week,
    @org.jspecify.annotations.Nullable Lesson lesson,
    boolean cancelled) {

  /** A class that is held, so it needs the substitute. */
  public Substitution(
      DatedAbsence absence,
      String teacherName,
      int week,
      @org.jspecify.annotations.Nullable Lesson lesson) {
    this(absence, teacherName, week, lesson, false);
  }

  /** The same line, with the class held on the date or not. */
  public Substitution withCancelled(boolean notHeld) {
    return new Substitution(absence, teacherName, week, lesson, notHeld);
  }

  public LocalDate date() {
    return absence.date();
  }
}
