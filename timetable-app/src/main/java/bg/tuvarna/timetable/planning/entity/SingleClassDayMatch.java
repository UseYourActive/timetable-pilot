package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import java.util.Comparator;

/**
 * One day on which a subgroup has a single class in at least one week (R17, #881).
 *
 * @param group the subgroup
 * @param day the weekday
 */
public record SingleClassDayMatch(StudentGroup group, CalendarDay day)
    implements ConstraintJustification, Comparable<SingleClassDayMatch> {

  private static final Comparator<SingleClassDayMatch> ORDER =
      Comparator.comparing(SingleClassDayMatch::group).thenComparing(m -> m.day().day());

  @Override
  public int compareTo(SingleClassDayMatch other) {
    return ORDER.compare(this, other);
  }

  /** Such as "СИТ 1к. 1а – сряда: само едно занятие". */
  @Override
  public String toString() {
    return "%s – %s: само едно занятие".formatted(group, day);
  }
}
