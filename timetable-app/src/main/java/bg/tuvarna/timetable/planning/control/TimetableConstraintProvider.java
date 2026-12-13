package bg.tuvarna.timetable.planning.control;

import static ai.timefold.solver.core.api.score.stream.ConstraintCollectors.toList;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.ConstraintProvider;
import ai.timefold.solver.core.api.score.stream.Joiners;
import ai.timefold.solver.core.api.score.stream.bi.BiConstraintCollector;
import ai.timefold.solver.core.api.score.stream.tri.TriConstraintStream;
import ai.timefold.solver.core.api.score.stream.uni.UniConstraintStream;
import bg.tuvarna.timetable.planning.entity.ExerciseGroup;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import java.time.DayOfWeek;
import java.util.List;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * The planning rules R1–R13 as Timefold constraints. Each constraint's name is its {@link Rule} id;
 * levels and weights come from {@link ConstraintWeights} through the solution's weight overrides.
 */
public class TimetableConstraintProvider implements ConstraintProvider {

  @Override
  public Constraint[] defineConstraints(ConstraintFactory factory) {
    return new Constraint[] {
      teachingWindow(factory),
      classStart(factory),
      termWeeks(factory),
      lunchBreak(factory),
      maxDailyHours(factory),
      lecturesOnlyDay(factory),
      sportLast(factory),
      roomConflict(factory),
      teacherConflict(factory),
      studentGroupConflict(factory),
      teacherUnavailable(factory),
      roomCapacity(factory),
      roomType(factory),
      roomRequest(factory),
      roomMultimedia(factory),
      teacherGaps(factory),
      studentGaps(factory)
    };
  }

  // ------------------------------------------------------------------ grid and term (R1, R3, R5)

  /** R1: a class ends by 20:00. */
  Constraint teachingWindow(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .filter(lesson -> TimeGrid.endsAfterDay(lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.TEACHING_WINDOW.id());
  }

  /** R1: 2-hour classes start at a period start; 3-hour ones also at 8:15 or 14:15. */
  Constraint classStart(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .filter(lesson -> !TimeGrid.startHours(lesson.getHours()).contains(lesson.getStartHour()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.CLASS_START.id());
  }

  /** R3: classes run only in the weeks of their term (maritime and final year: weeks 1–10). */
  Constraint termWeeks(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .filter(lesson -> lesson.getWeeks().lastWeek() > lesson.getSpec().lastTermWeek())
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.TERM_WEEKS.id());
  }

  /** R5: nothing between 12:45 and 13:30. */
  Constraint lunchBreak(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .filter(lesson -> TimeGrid.crossesLunch(lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.LUNCH_BREAK.id());
  }

  // ------------------------------------------------------------------ student days (R6, R7, R8)

  /** R6: at most 6 academic hours per subgroup per day, penalized per extra hour. */
  Constraint maxDailyHours(ConstraintFactory factory) {
    return groupDays(factory)
        .filter((group, day, lessons) -> DayLoad.excessHours(lessons) > 0)
        .penalize(HardSoftScore.ONE_HARD, (group, day, lessons) -> DayLoad.excessHours(lessons))
        .asConstraint(Rule.MAX_DAILY_HOURS.id());
  }

  /**
   * R7: avoid days on which a subgroup has only lectures. A strong preference, not a must (the
   * university's new rule; current plans do not always meet it): soft, weighted in
   * application.properties. Applies to subgroups that have at least one other class in the data; a
   * subgroup whose exercises are all taught by other departments (not in the export) cannot meet
   * it.
   */
  Constraint lecturesOnlyDay(ConstraintFactory factory) {
    return groupDays(factory)
        .filter((group, day, lessons) -> DayLoad.hasLecturesOnlyWeek(lessons))
        .ifExists(
            ExerciseGroup.class,
            Joiners.equal((group, day, lessons) -> group, ExerciseGroup::group))
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(Rule.LECTURES_ONLY_DAY.id());
  }

  /** R8: sport is a subgroup's last class of the day: a strong preference (soft, weighted). */
  Constraint sportLast(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(lesson -> PLACED.test(lesson) && lesson.getType() == LessonType.SPORT)
        .join(
            placed(factory),
            Joiners.equal(Lesson::getDay),
            Joiners.lessThan(Lesson::getStartHour),
            Joiners.filtering((sport, later) ->
                sport.sharesGroupWith(later) && sport.getWeeks().overlaps(later.getWeeks())))
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(Rule.SPORT_LAST.id());
  }

  // ------------------------------------------------------------------ conflicts (R10, R11)

  /** R10: a room hosts one class at a time (odd/even weeks may share). */
  Constraint roomConflict(ConstraintFactory factory) {
    return factory
        .forEachUniquePair(
            Lesson.class,
            Joiners.equal(Lesson::getDay),
            Joiners.equal(Lesson::assignedRoom),
            Joiners.overlapping(Lesson::getStartHour, Lesson::getEndHour))
        .filter((first, second) ->
            !first.assignedRoom().isShared() && first.getWeeks().overlaps(second.getWeeks()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.ROOM_CONFLICT.id());
  }

  /** R10: a teacher teaches one class at a time. */
  Constraint teacherConflict(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .join(
            placed(factory),
            Joiners.lessThan(Lesson::getId),
            Joiners.equal(Lesson::getDay),
            Joiners.equal(lesson -> lesson.getTeacher().id()),
            Joiners.overlapping(Lesson::getStartHour, Lesson::getEndHour))
        .filter((first, second) -> first.getWeeks().overlaps(second.getWeeks()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.TEACHER_CONFLICT.id());
  }

  /** R10: a subgroup attends one class at a time. */
  Constraint studentGroupConflict(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .join(
            placed(factory),
            Joiners.lessThan(Lesson::getId),
            Joiners.equal(Lesson::getDay),
            Joiners.overlapping(Lesson::getStartHour, Lesson::getEndHour))
        .filter((first, second) ->
            first.sharesGroupWith(second) && first.getWeeks().overlaps(second.getWeeks()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.STUDENT_GROUP_CONFLICT.id());
  }

  /** R11: a teacher's fixed commitments (councils, committees) block their time. */
  Constraint teacherUnavailable(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .filter(lesson ->
            lesson
                .getTeacher()
                .isBlocked(lesson.getDay(), lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.TEACHER_UNAVAILABLE.id());
  }

  // ------------------------------------------------------------------ rooms (R12)

  /** R12: the room seats every student of the class. */
  Constraint roomCapacity(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> lesson.assignedRoom().capacity() < lesson.getSpec().studentCount())
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.ROOM_CAPACITY.id());
  }

  /** R12: the room has the type the class needs (when the perfokarta names no room). */
  Constraint roomType(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> {
          var required = lesson.getSpec().requiredRoomType();
          return required != null && lesson.assignedRoom().type() != required;
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.ROOM_TYPE.id());
  }

  /** R12: the room is one the perfokarta names, when it names any. */
  Constraint roomRequest(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> {
          var allowed = lesson.getSpec().allowedRoomIds();
          return !allowed.isEmpty() && !allowed.contains(lesson.assignedRoom().id());
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.ROOM_REQUEST.id());
  }

  /** R12: the room has a projector, and a computer when the teacher brings none. */
  Constraint roomMultimedia(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> {
          Room room = lesson.assignedRoom();
          return (lesson.getSpec().needsProjector() && !room.hasProjector())
              || (lesson.getSpec().needsPc() && !room.hasPc());
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(Rule.ROOM_MULTIMEDIA.id());
  }

  // ------------------------------------------------------------------ gaps (R13)

  /** R13: few idle hours between a teacher's classes, per academic hour. */
  Constraint teacherGaps(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .groupBy(Lesson::getTeacher, Lesson::getDay, toList())
        .filter((teacher, day, lessons) -> DayLoad.gapHours(lessons) > 0)
        .penalize(HardSoftScore.ONE_SOFT, (teacher, day, lessons) -> DayLoad.gapHours(lessons))
        .asConstraint(Rule.TEACHER_GAPS.id());
  }

  /** R13: few idle hours between a subgroup's classes, per academic hour. */
  Constraint studentGaps(ConstraintFactory factory) {
    return groupDays(factory)
        .filter((group, day, lessons) -> DayLoad.gapHours(lessons) > 0)
        .penalize(HardSoftScore.ONE_SOFT, (group, day, lessons) -> DayLoad.gapHours(lessons))
        .asConstraint(Rule.STUDENT_GAPS.id());
  }

  /**
   * A class with a timeslot. Time-based rules count a class as soon as its time is set, so the
   * construction heuristic (timeslot first, then room; see solverConfig.xml) sees conflicts when it
   * picks the time. Room rules wait for the room.
   */
  private static final Predicate<Lesson> PLACED = lesson -> lesson.getTimeslot() != null;

  private static UniConstraintStream<Lesson> placed(ConstraintFactory factory) {
    return factory.forEachIncludingUnassigned(Lesson.class).filter(PLACED);
  }

  // Shared functions, so the three per-subgroup-per-day rules reuse one stream node.
  private static final Function<Lesson, List<StudentGroup>> GROUPS = Lesson::getGroups;
  private static final Function<List<StudentGroup>, Iterable<StudentGroup>> FLATTEN =
      groups -> groups;
  private static final BiFunction<Lesson, StudentGroup, StudentGroup> GROUP =
      (lesson, group) -> group;
  private static final BiFunction<Lesson, StudentGroup, DayOfWeek> DAY =
      (lesson, group) -> lesson.getDay();
  private static final BiConstraintCollector<Lesson, StudentGroup, ?, List<Lesson>> LESSONS =
      toList((lesson, group) -> lesson);

  /** Each subgroup's classes per day. */
  private static TriConstraintStream<StudentGroup, DayOfWeek, List<Lesson>> groupDays(
      ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(PLACED)
        .expand(GROUPS)
        .flattenLast(FLATTEN)
        .groupBy(GROUP, DAY, LESSONS);
  }
}
