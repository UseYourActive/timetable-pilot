package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintCollectors;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/** E14: an examiner has at most one exam a day. Penalty: each extra sitting. */
public final class TeacherDailyLoad extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.TEACHER_DAILY_LOAD;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.placed(factory)
        .expand(Exam::getExaminers)
        .flattenLast(examiners -> examiners)
        .groupBy(
            (exam, teacher) -> teacher,
            (exam, teacher) -> exam.assignedSlot().date(),
            ConstraintCollectors.countDistinct((Exam exam, String teacher) -> exam.getSitting()))
        .filter((teacher, date, sittings) -> sittings > 1)
        .penalize(HardSoftScore.ONE_SOFT, (teacher, date, sittings) -> sittings - 1)
        .asConstraint(id());
  }
}
