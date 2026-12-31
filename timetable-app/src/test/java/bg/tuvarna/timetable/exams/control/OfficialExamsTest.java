package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import java.time.DayOfWeek;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

class OfficialExamsTest {

  @Test
  void full_time_regular_session_has_438_sittings_with_groups() {
    ExamSessionInput input = OfficialExams.fullTimeRegular(ExamSolveFixtures.official());
    assertThat(input.exams()).hasSize(438);
    assertThat(input.exams()).allSatisfy(exam -> assertThat(exam.groups()).isNotEmpty());
    assertThat(input.session().minDaysBetween()).isNull();
  }

  @Test
  void full_time_resits_are_one_entry_per_teacher_without_groups() {
    ExamSessionInput input = OfficialExams.fullTimeResit(ExamSolveFixtures.official());
    assertThat(input.exams()).hasSize(198);
    assertThat(input.exams())
        .allSatisfy(exam -> {
          assertThat(exam.groups()).isEmpty();
          assertThat(exam.examiners()).hasSize(1);
        });
  }

  @Test
  void part_time_rows_are_a_regular_exam_and_its_resit_in_one_plan() {
    ExamSessionInput input = OfficialExams.partTime(ExamSolveFixtures.official());
    assertThat(input.session().studyForm()).isEqualTo(StudyForm.PART_TIME);
    assertThat(input.exams()).hasSize(2 * 536);
    Set<String> regular =
        input.exams().stream()
            .filter(exam -> exam.kind() == ExamKind.REGULAR)
            .map(ExamSessionInput.ExamInput::id)
            .collect(Collectors.toSet());
    assertThat(regular).hasSize(536);
    assertThat(input.exams())
        .filteredOn(exam -> exam.kind() == ExamKind.RESIT)
        .hasSize(536)
        .allSatisfy(resit -> assertThat(regular).contains(resit.resitOf()));
  }

  @Test
  void part_time_session_builds_with_resits_linked_to_their_regular_exam() {
    ExamSchedule problem =
        ExamSolveFixtures.service()
            .problem(OfficialExams.partTime(ExamSolveFixtures.official()), Fixtures.rooms());
    assertThat(problem.getSession().studyForm()).isEqualTo(StudyForm.PART_TIME);
    assertThat(problem.getSlots())
        .allSatisfy(slot ->
            assertThat(slot.date().getDayOfWeek()).isIn(DayOfWeek.FRIDAY, DayOfWeek.SATURDAY));
  }

  @Test
  void two_teachers_in_one_row_are_two_examiners() {
    assertThat(OfficialExams.examiners("ас. д-р Ст. Станчев и гл.ас. д-р Ст. Колев"))
        .isEqualTo(List.of("ас. д-р Ст. Станчев", "гл.ас. д-р Ст. Колев"));
  }

  @Test
  void spaces_around_the_separators_do_not_belong_to_the_names() {
    assertThat(OfficialExams.examiners(" ас. А  и\t гл.ас. Б ,  доц. Илиев "))
        .isEqualTo(List.of("ас. А", "гл.ас. Б", "доц. Илиев"));
  }

  /** The time grew with the square of the spaces: 40 000 took 4 s, 100 000 would take 25 s. */
  @Test
  void a_long_run_of_spaces_is_split_in_linear_time() {
    String teacher = "ас. А" + " ".repeat(100_000) + "Б";
    assertTimeoutPreemptively(
        Duration.ofSeconds(5),
        () -> assertThat(OfficialExams.examiners(teacher)).isEqualTo(List.of(teacher)));
  }
}
