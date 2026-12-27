package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * The order of the exam calendar list (ticket #259): groups first, then examiners, each by name.
 */
class ExamCalendarFileStoreTest {

  private static final UUID RUN = UUID.randomUUID();
  private static final OffsetDateTime AT = OffsetDateTime.parse("2027-01-20T10:00:00Z");

  @Test
  void groups_come_first_then_examiners_each_by_name() {
    List<ExamCalendarFile> sorted =
        ExamCalendarFileStore.sorted(
            List.of(
                file("exam-teacher-0000000000000002", "Н. Иванов"),
                file("exam-group-0000000000000002", "СИТ, 2 курс"),
                file("exam-teacher-0000000000000001", "А. Петров"),
                file("exam-group-0000000000000001", "АИУКС, 1 курс")));

    assertThat(sorted)
        .extracting(ExamCalendarFile::name)
        .containsExactly("АИУКС, 1 курс", "СИТ, 2 курс", "А. Петров", "Н. Иванов");
  }

  @Test
  void equal_names_keep_a_stable_order_by_key() {
    List<ExamCalendarFile> sorted =
        ExamCalendarFileStore.sorted(
            List.of(
                file("exam-teacher-00000000000000bb", "Н. Иванов"),
                file("exam-teacher-00000000000000aa", "Н. Иванов")));

    assertThat(sorted)
        .extracting(ExamCalendarFile::key)
        .containsExactly("exam-teacher-00000000000000aa", "exam-teacher-00000000000000bb");
  }

  @Test
  void a_key_tells_a_group_from_an_examiner() {
    assertThat(file("exam-group-0000000000000001", "x").isGroup()).isTrue();
    assertThat(file("exam-teacher-0000000000000001", "x").isGroup()).isFalse();
  }

  private static ExamCalendarFile file(String key, String name) {
    return new ExamCalendarFile(RUN, key, name, "BEGIN:VCALENDAR", AT);
  }
}
