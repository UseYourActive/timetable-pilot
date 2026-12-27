package bg.tuvarna.timetable.planning.control.constraints;

import static ai.timefold.solver.core.api.score.stream.ConstraintCollectors.toList;

import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.bi.BiConstraintCollector;
import ai.timefold.solver.core.api.score.stream.tri.TriConstraintStream;
import ai.timefold.solver.core.api.score.stream.uni.UniConstraintStream;
import bg.tuvarna.timetable.planning.entity.CalendarDay;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.List;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * Streams used by several constraints. Timefold shares a stream node only when the same function
 * instances build it, so these are constants and not lambdas in each constraint (ADR 0008).
 */
final class SharedStreams {

  private SharedStreams() {}

  /**
   * A class with a timeslot. Time-based rules count a class as soon as its time is set, so the
   * construction heuristic (timeslot first, then room; see solverConfig.xml) sees conflicts when it
   * picks the time. Room rules wait for the room.
   */
  static final Predicate<Lesson> PLACED = lesson -> lesson.getTimeslot() != null;

  /** A part-time class with a date (R9). */
  static final Predicate<Lesson> DATED = lesson -> lesson.getTimeslot() != null && lesson.isDated();

  private static final Function<Lesson, List<StudentGroup>> GROUPS = Lesson::getGroups;
  private static final Function<List<StudentGroup>, Iterable<StudentGroup>> FLATTEN =
      groups -> groups;
  private static final BiFunction<Lesson, StudentGroup, StudentGroup> GROUP =
      (lesson, group) -> group;
  private static final BiFunction<Lesson, StudentGroup, CalendarDay> DAY =
      (lesson, group) -> lesson.getCalendarDay();
  private static final BiConstraintCollector<Lesson, StudentGroup, ?, List<Lesson>> LESSONS =
      toList((lesson, group) -> lesson);

  /** Every class that has a timeslot. */
  static UniConstraintStream<Lesson> timedLessons(ConstraintFactory factory) {
    return factory.forEachIncludingUnassigned(Lesson.class).filter(PLACED);
  }

  /** Every part-time class that has a date. */
  static UniConstraintStream<Lesson> datedLessons(ConstraintFactory factory) {
    return timedLessons(factory).filter(DATED);
  }

  /** Each subgroup's classes per day. */
  static TriConstraintStream<StudentGroup, CalendarDay, List<Lesson>> groupDays(
      ConstraintFactory factory) {
    return timedLessons(factory).expand(GROUPS).flattenLast(FLATTEN).groupBy(GROUP, DAY, LESSONS);
  }
}
