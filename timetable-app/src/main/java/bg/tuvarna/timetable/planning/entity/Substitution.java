package bg.tuvarna.timetable.planning.entity;

import java.time.LocalDate;

/**
 * A class that needs a substitute teacher on one date, or an absence outside the term.
 *
 * @param absence the teacher's absence
 * @param teacherName the absent teacher
 * @param week teaching week of the date (0 when the date is outside the term)
 * @param lesson the class to cover; null when the absence hits no class
 */
public record Substitution(
    DatedAbsence absence,
    String teacherName,
    int week,
    @org.jspecify.annotations.Nullable Lesson lesson) {

  public LocalDate date() {
    return absence.date();
  }
}
