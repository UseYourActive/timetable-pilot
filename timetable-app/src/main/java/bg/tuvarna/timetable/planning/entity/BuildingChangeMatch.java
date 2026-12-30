package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/**
 * Two classes that follow each other directly in different buildings (R19, #885).
 *
 * @param groups the subgroups that have both classes, sorted; empty when only the teacher does
 * @param teacher the name of the teacher of both classes; null when they have different teachers
 * @param start when the second class starts
 * @param from the room of the first class
 * @param to the room of the second class
 */
public record BuildingChangeMatch(
    List<StudentGroup> groups, @Nullable String teacher, Timeslot start, Room from, Room to)
    implements ConstraintJustification, Comparable<BuildingChangeMatch> {

  /** Subgroups named in the text; the others are only counted. */
  private static final int NAMED_GROUPS = 3;

  private static final Comparator<BuildingChangeMatch> ORDER =
      Comparator.comparing(BuildingChangeMatch::who)
          .thenComparing(m -> m.start().day())
          .thenComparing(m -> m.start().startHour())
          .thenComparing(m -> m.from().id())
          .thenComparing(m -> m.to().id());

  public BuildingChangeMatch {
    groups = List.copyOf(groups);
  }

  @Override
  public int compareTo(BuildingChangeMatch other) {
    return ORDER.compare(this, other);
  }

  /** Such as "СИТ 1к. 1а – вторник: 305 ТВ, след 608 Е". */
  @Override
  public String toString() {
    return "%s – %s: %s, след %s".formatted(who(), TimeGrid.dayLabel(start.day()), to, from);
  }

  /** The first subgroups, how many more there are, and the teacher. */
  private String who() {
    String named =
        groups.stream()
            .limit(NAMED_GROUPS)
            .map(StudentGroup::toString)
            .collect(Collectors.joining(", "));
    int more = groups.size() - NAMED_GROUPS;
    return Stream.of(more > 0 ? named + " и още " + more : named, teacher == null ? "" : teacher)
        .filter(part -> !part.isEmpty())
        .collect(Collectors.joining(", "));
  }
}
