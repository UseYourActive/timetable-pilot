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
