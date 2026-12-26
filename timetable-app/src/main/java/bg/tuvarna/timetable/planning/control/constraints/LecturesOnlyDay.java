package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.ExerciseGroup;
import bg.tuvarna.timetable.planning.entity.Rule;

/**
 * R7: avoid days on which a subgroup has only lectures. A strong preference, not a must (the
 * university's new rule; current plans do not always meet it): soft, weighted in
 * application.properties. Applies to subgroups that have at least one other class in the data; a
 * subgroup whose exercises are all taught by other departments (not in the export) cannot meet it.
 * Only the weekly full-time timetable counts: a part-time date (R9) often has one block, and the
 * official part-time sheets have dates with lectures only (ADR 0015).
 */
public final class LecturesOnlyDay implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.LECTURES_ONLY_DAY.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.groupDays(factory)
        .filter((group, day, lessons) -> day.date() == null && DayLoad.hasLecturesOnlyWeek(lessons))
        .ifExists(
            ExerciseGroup.class,
            Joiners.equal((group, day, lessons) -> group, ExerciseGroup::group))
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(id());
  }
}
