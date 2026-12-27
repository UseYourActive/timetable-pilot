package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.api.model.ExamKind;
import org.junit.jupiter.api.Test;

/** The keys and names of the exam calendars (ticket #258). */
class ExamCalendarKeyTest {

  static final String GROUP = "СИТ 2к. 1а";

  @Test
  void the_key_is_the_start_of_the_sha256_of_kind_study_form_and_owner() {
    assertThat(ExamCalendarExporter.key("exam-group-", ExamKind.REGULAR, "FULL_TIME", GROUP))
        .isEqualTo("exam-group-bcb5fab034435159");
    assertThat(ExamCalendarExporter.key("exam-group-", ExamKind.RESIT, "FULL_TIME", GROUP))
        .isEqualTo("exam-group-e7a4585d49748bb3");
  }

  @Test
  void the_key_is_stable_and_differs_by_kind_study_form_and_name() {
    String key = ExamCalendarExporter.key("exam-group-", ExamKind.REGULAR, "FULL_TIME", GROUP);

    assertThat(ExamCalendarExporter.key("exam-group-", ExamKind.REGULAR, "FULL_TIME", GROUP))
        .isEqualTo(key);
    assertThat(ExamCalendarExporter.key("exam-group-", ExamKind.RESIT, "FULL_TIME", GROUP))
        .isNotEqualTo(key);
    assertThat(ExamCalendarExporter.key("exam-group-", ExamKind.REGULAR, "PART_TIME", GROUP))
        .isNotEqualTo(key);
    assertThat(ExamCalendarExporter.key("exam-group-", ExamKind.REGULAR, "FULL_TIME", "СИТ 2к. 1б"))
        .isNotEqualTo(key);
    assertThat(key).hasSize("exam-group-".length() + 16);
  }

  @Test
  void the_name_says_when_it_is_a_resit_session() {
    assertThat(ExamCalendarExporter.name(GROUP, ExamKind.REGULAR)).isEqualTo("СИТ 2к. 1а, изпити");
    assertThat(ExamCalendarExporter.name("доц. Х", ExamKind.RESIT))
        .isEqualTo("доц. Х, изпити (поправителна сесия)");
  }
}
