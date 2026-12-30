package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import java.util.List;

/** E18: an examiner does not teach at the time of the exam. Penalty: each sitting × class. */
public final class TeacherWeeklyClass extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.TEACHER_WEEKLY_CLASS;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.classesOfExaminers(factory)
        .penalize(HardSoftScore.ONE_SOFT)
        .justifyWith((sitting, weekly, exam, score) ->
            DefaultConstraintJustification.of(score, exam, weekly))
        .indictWith((sitting, weekly, exam) -> List.of(exam, weekly))
        .asConstraint(id());
  }
}
