package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Rule;

/**
 * R11: a teacher's fixed weekly commitments (councils, committees) block their time; a part-time
 * date before the full-time term starts is not blocked by them (open question R9f).
 */
public final class TeacherUnavailable implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHER_UNAVAILABLE.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .filter(lesson ->
            lesson.inTerm()
                && lesson
                    .getTeacher()
                    .isBlocked(lesson.getDay(), lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
