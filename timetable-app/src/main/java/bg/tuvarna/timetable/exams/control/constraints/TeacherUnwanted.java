package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import java.util.List;

/** E11 avoid times an examiner would rather not examine. Penalty: each sitting × broken wish. */
public final class TeacherUnwanted extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.TEACHER_UNWANTED;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.brokenWishes(factory, PreferenceKind.UNWANTED)
        .penalize(HardSoftScore.ONE_SOFT)
        .justifyWith(
            (sitting, wish, exam, score) -> DefaultConstraintJustification.of(score, exam, wish))
        .indictWith((sitting, wish, exam) -> List.of(exam, wish))
        .asConstraint(id());
  }
}
