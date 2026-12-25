package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintCollectors;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import java.util.Comparator;
import java.util.List;

/**
 * E12: prefer times an examiner would like to examine. Reward: each sitting × examiner that lies
 * wholly inside one of the examiner's preferred times.
 */
public final class TeacherPreferred extends ExamConstraint {

  private static final Comparator<Exam> BY_ID = Comparator.comparing(Exam::getId);

  @Override
  ExamRule examRule() {
    return ExamRule.TEACHER_PREFERRED;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.placedWithExaminer(factory)
        .ifExists(
            TeacherPreference.class,
            Joiners.equal((exam, teacher) -> teacher, TeacherPreference::teacher),
            Joiners.filtering((exam, teacher, wish) ->
                wish.kind() == PreferenceKind.PREFERRED && wish.contains(exam)))
        .groupBy(
            (exam, teacher) -> exam.getSitting(),
            (exam, teacher) -> teacher,
            ConstraintCollectors.min((Exam exam, String teacher) -> exam, BY_ID))
        .reward(HardSoftScore.ONE_SOFT)
        .justifyWith((sitting, teacher, exam, score) ->
            DefaultConstraintJustification.of(score, exam, teacher))
        .indictWith((sitting, teacher, exam) -> List.of(exam))
        .asConstraint(id());
  }
}
