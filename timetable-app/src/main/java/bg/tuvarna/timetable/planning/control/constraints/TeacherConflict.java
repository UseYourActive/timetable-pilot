package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R10: a teacher teaches one class at a time. */
public final class TeacherConflict implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHER_CONFLICT.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.placed(factory)
        .join(
            SharedStreams.placed(factory),
            Joiners.lessThan(Lesson::getId),
            Joiners.equal(Lesson::getDay),
            Joiners.equal(lesson -> lesson.getTeacher().id()),
            Joiners.overlapping(Lesson::getStartHour, Lesson::getEndHour))
        .filter((first, second) -> first.getWeeks().overlaps(second.getWeeks()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
