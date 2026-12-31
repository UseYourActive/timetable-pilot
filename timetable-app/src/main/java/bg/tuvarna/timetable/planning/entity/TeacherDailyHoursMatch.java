package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import java.util.Comparator;

/**
 * One day of a teacher above the limit (R20, #996).
 *
 * @param teacher the teacher
 * @param day the day
 * @param hours different academic hours with a class in the busiest week
 * @param limit the limit that applied
 */
public record TeacherDailyHoursMatch(Teacher teacher, CalendarDay day, int hours, int limit)
    implements ConstraintJustification, Comparable<TeacherDailyHoursMatch> {

  private static final Comparator<TeacherDailyHoursMatch> ORDER =
      Comparator.comparing((TeacherDailyHoursMatch m) -> m.teacher().name())
          .thenComparing(m -> m.teacher().id())
          .thenComparing(m -> m.day().day());

  @Override
  public int compareTo(TeacherDailyHoursMatch other) {
    return ORDER.compare(this, other);
  }

  /** Such as "ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ – сряда: 10 ч., граница 8 ч.". */
  @Override
  public String toString() {
    return "%s – %s: %d ч., граница %d ч.".formatted(teacher.name(), day, hours, limit);
  }
}
