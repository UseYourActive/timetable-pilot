package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.control.LessonMother;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.time.LocalDate;
import java.util.List;

/** Proposed exams for the tests of other components, as the solver reads them. */
public final class ExamProposalMother {

  private ExamProposalMother() {}

  /** The groups of the exams proposed for one lecture of the given subgroups. */
  public static List<StudentGroup> groupsProposedFor(StudentGroup... subgroups) {
    ExamProposal proposal =
        ExamProposals.from(
            List.of(LessonMother.lesson().groups(subgroups).spec()), Semester.ZIMEN);
    ExamSessionInput input =
        new ExamSessionInput(
            false,
            new ExamSessionInput.Session(
                ExamKind.REGULAR,
                StudyForm.FULL_TIME,
                2026,
                "ZIMEN",
                LocalDate.of(2027, 1, 11),
                LocalDate.of(2027, 1, 30),
                null,
                null,
                null),
            List.of(),
            proposal.exams());
    return ExamProblemBuilder.build(
            input, Fixtures.rooms(), ExamGaps.defaults(), ExamConstraintWeights.defaults())
        .getExams()
        .stream()
        .flatMap(exam -> exam.getGroups().stream())
        .toList();
  }
}
