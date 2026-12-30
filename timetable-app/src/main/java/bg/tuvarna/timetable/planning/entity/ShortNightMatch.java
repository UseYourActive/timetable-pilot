package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import java.time.DayOfWeek;
import java.util.Comparator;

/**
 * One evening of a subgroup that ends at 19:00 or later before a day that starts at 7:15 (R18,
 * #882).
 *
 * @param group the subgroup
 * @param evening the weekday of the late classes; the early ones are on the day after it
 */
public record ShortNightMatch(StudentGroup group, DayOfWeek evening)
    implements ConstraintJustification, Comparable<ShortNightMatch> {

  private static final Comparator<ShortNightMatch> ORDER =
      Comparator.comparing(ShortNightMatch::group).thenComparing(ShortNightMatch::evening);

  @Override
  public int compareTo(ShortNightMatch other) {
    return ORDER.compare(this, other);
  }

  /** Such as "СИТ 1к. 1а – понеделник: край в 19:00 или по-късно, вторник: начало в 7:15". */
  @Override
  public String toString() {
    return "%s – %s: край в 19:00 или по-късно, %s: начало в 7:15"
        .formatted(group, TimeGrid.dayLabel(evening), TimeGrid.dayLabel(evening.plus(1)));
  }
}
