package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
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
  void two_teachers_in_one_row_are_two_examiners() {
    assertThat(OfficialExams.examiners("ас. д-р Ст. Станчев и гл.ас. д-р Ст. Колев"))
        .isEqualTo(List.of("ас. д-р Ст. Станчев", "гл.ас. д-р Ст. Колев"));
  }
}
