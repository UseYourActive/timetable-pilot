package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.BuildingChangeMatch;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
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
 */
public final class BuildingChange implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.BUILDING_CHANGE.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> inABuilding(lesson) && !endsBeforeLunch(lesson))
        .join(
            factory.forEach(Lesson.class).filter(BuildingChange::inABuilding),
            Joiners.equal(Lesson::getDay),
            Joiners.equal(Lesson::getEndHour, Lesson::getStartHour),
            Joiners.filtering((first, second) ->
                !first.assignedRoom().sameBuilding(second.assignedRoom())
                    && cost(first, second) > 0))
        .penalize(HardSoftScore.ONE_SOFT, BuildingChange::cost)
        .justifyWith((first, second, score) -> match(first, second))
        .asConstraint(id());
  }

  private static boolean inABuilding(Lesson lesson) {
    return !lesson.isDated() && lesson.assignedRoom().building() != null;
  }

  private static boolean endsBeforeLunch(Lesson lesson) {
    return lesson.getEndHour() == TimeGrid.LAST_HOUR_BEFORE_LUNCH + 1;
  }

  /** The subgroups that go from one class to the other, plus one for a teacher who does. */
  private static int cost(Lesson first, Lesson second) {
    // No subgroup attends in a week in which the class does not take place.
    if (!first.getWeeks().overlaps(second.getWeeks())) {
      return 0;
    }
    int cost = sameTeacher(first, second) ? 1 : 0;
    // Plain loops: this runs for every two classes in neighbouring periods of a day.
    for (StudentGroup group : first.getGroups()) {
      if (attendsBoth(group, first, second)) {
        cost++;
      }
    }
    return cost;
  }

  private static boolean sameTeacher(Lesson first, Lesson second) {
    return first.getTeacher().id().equals(second.getTeacher().id());
  }

  private static boolean attendsBoth(StudentGroup group, Lesson first, Lesson second) {
    return second.getGroups().contains(group)
        && first.getSpec().weeksOf(group).overlaps(second.getSpec().weeksOf(group));
  }

  private static BuildingChangeMatch match(Lesson first, Lesson second) {
    List<StudentGroup> groups = new ArrayList<>();
    for (StudentGroup group : first.getGroups()) {
      if (attendsBoth(group, first, second)) {
        groups.add(group);
      }
    }
    return new BuildingChangeMatch(
        groups,
        sameTeacher(first, second) ? second.getTeacher().name() : null,
        second.slot(),
        first.assignedRoom(),
        second.assignedRoom());
  }
}
