package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import java.util.Comparator;

/**
 * One day of a subgroup above its daily limit (R6), with the limit that applied (#21).
 *
 * @param group the subgroup
 * @param day the day
 * @param hours academic hours of the day in its busiest week
 * @param limit the limit that applied
 * @param ownLimit true when the limit is the programme's own one, not the default
 */
public record DailyHoursMatch(
    StudentGroup group, CalendarDay day, int hours, int limit, boolean ownLimit)
    implements ConstraintJustification, Comparable<DailyHoursMatch> {

  private static final Comparator<DailyHoursMatch> ORDER =
      Comparator.comparing(DailyHoursMatch::group)
          .thenComparing(m -> m.day().day())
          .thenComparing(m -> String.valueOf(m.day().date()));

  @Override
  public int compareTo(DailyHoursMatch other) {
    return ORDER.compare(this, other);
  }

  /** Such as "ИИ 1к. 1а – понеделник: 9 ч., граница 7 ч. (на специалността)". */
  @Override
  public String toString() {
    return "%s – %s: %d ч., граница %d ч. (%s)"
        .formatted(group, day, hours, limit, ownLimit ? "на специалността" : "по подразбиране");
  }
}
