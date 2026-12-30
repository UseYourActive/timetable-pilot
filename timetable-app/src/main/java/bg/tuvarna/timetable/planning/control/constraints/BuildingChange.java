package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintCollectors;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.BuildingChangeMatch;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.List;

/**
 * R19: two classes of a subgroup or a teacher that follow each other directly should be in the same
 * building (#885). One match per pair of classes; it costs the number of subgroups that have both,
 * plus one when the teacher is the same. The second class starts in the hour in which the first
 * ends; lunch between them is time enough. Only the weekly full-time timetable counts; a part-time
 * date (R9) does not (ADR 0015).
 *
 * <p>This is a room rule: it waits until both classes have a room, and a room without a building
 * (the sports hall) never counts.
 *
 * <p>The join looks up the next class of each subgroup and teacher. A join of the classes by day
 * and hour alone compares every class with all those in the next period, which cost the solver a
 * fifth of its speed (Q001).
 */
public final class BuildingChange implements PlanningConstraint {

  /**
   * One end of a class for one of the people who attend it.
   *
   * @param who the subgroup, or the id of the teacher
   * @param day the day of the class
   * @param hour the hour in which the first class ends or the second one starts
   * @param weeks the weeks in which they have the class
   * @param building the building of the room, so that only another building makes another record
   * @param lesson the class
   */
  private record ClassEnd(
      Object who, DayOfWeek day, int hour, WeekSet weeks, String building, Lesson lesson) {}

  @Override
  public String id() {
    return Rule.BUILDING_CHANGE.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> !lesson.isDated() && !endsBeforeLunch(lesson))
        .flattenLast(lesson -> classEnds(lesson, lesson.getEndHour()))
        .join(
            factory
                .forEach(Lesson.class)
                .filter(lesson -> !lesson.isDated())
                .flattenLast(lesson -> classEnds(lesson, lesson.getStartHour())),
            Joiners.equal(ClassEnd::who),
            Joiners.equal(ClassEnd::day),
            Joiners.equal(ClassEnd::hour),
            Joiners.filtering((first, second) ->
                first.weeks().overlaps(second.weeks())
                    && !first.building().equals(second.building())))
        .groupBy(
            (first, second) -> first.lesson(),
            (first, second) -> second.lesson(),
            ConstraintCollectors.countBi())
        .penalize(HardSoftScore.ONE_SOFT, (first, second, people) -> people)
        .justifyWith((first, second, people, score) -> match(first, second))
        .asConstraint(id());
  }

  private static boolean endsBeforeLunch(Lesson lesson) {
    return lesson.getEndHour() == TimeGrid.LAST_HOUR_BEFORE_LUNCH + 1;
  }

  /**
   * The class at that hour for its teacher and for each of its subgroups; nothing for a class in a
   * room without a building.
   */
  private static List<ClassEnd> classEnds(Lesson lesson, int hour) {
    String building = lesson.assignedRoom().building();
    if (building == null) {
      return List.of();
    }
    DayOfWeek day = lesson.getDay();
    List<ClassEnd> ends = new ArrayList<>(lesson.getGroups().size() + 1);
    ends.add(
        new ClassEnd(lesson.getTeacher().id(), day, hour, lesson.getWeeks(), building, lesson));
    for (StudentGroup group : lesson.getGroups()) {
      ends.add(new ClassEnd(group, day, hour, lesson.getSpec().weeksOf(group), building, lesson));
    }
    return ends;
  }

  private static BuildingChangeMatch match(Lesson first, Lesson second) {
    List<StudentGroup> groups =
        first.getGroups().stream()
            .filter(second.getGroups()::contains)
            .filter(
                group -> first.getSpec().weeksOf(group).overlaps(second.getSpec().weeksOf(group)))
            .toList();
    boolean sameTeacher =
        first.getTeacher().id().equals(second.getTeacher().id())
            && first.getWeeks().overlaps(second.getWeeks());
    return new BuildingChangeMatch(
        groups,
        sameTeacher ? second.getTeacher().name() : null,
        second.slot(),
        first.assignedRoom(),
        second.assignedRoom());
  }
}
