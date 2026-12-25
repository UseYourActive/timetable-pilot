package bg.tuvarna.timetable;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.Room;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Path;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * The synthetic exam session (data/synthetic/exam-session-regular.json) is marked synthetic and
 * follows docs/specs/exams/exam-planning.md, so the exam tickets can rely on it.
 */
class ExamSessionExampleTest {

  private static final Path EXAMPLE =
      Fixtures.locateFile("data/synthetic/exam-session-regular.json");
  private static final Set<String> FORMS = Set.of("WRITTEN", "ORAL", "PRACTICAL");
  private static final Set<String> ROOM_TYPES =
      Set.of("LECTURE_HALL", "SEMINAR_ROOM", "COMPUTER_LAB");
  private static final Set<String> PREFERENCE_KINDS =
      Set.of("PREFERRED", "UNWANTED", "UNAVAILABLE");
  private static final LocalTime DAY_END = LocalTime.of(20, 0);

  private static JsonNode doc;
  private static JsonNode session;

  @BeforeAll
  static void read() throws IOException {
    doc = Fixtures.mapper().readTree(EXAMPLE.toFile());
    session = doc.path("session");
  }

  @Test
  void is_marked_synthetic() {
    assertThat(doc.path("synthetic").asBoolean()).isTrue();
    assertThat(doc.path("note").asText()).startsWith("SYNTHETIC DATA");
  }

  @Test
  void session_is_a_regular_full_time_session_with_exam_days() {
    assertThat(session.path("kind").asText()).isIn("REGULAR", "RESIT");
    assertThat(session.path("studyForm").asText()).isIn("FULL_TIME", "PART_TIME");
    assertThat(first()).isBeforeOrEqualTo(last());
    assertThat(session.path("minDaysBetween").asInt()).isGreaterThanOrEqualTo(1);
    assertThat(examDays()).hasSizeGreaterThanOrEqualTo(10);
  }

  @Test
  void exams_are_complete_and_ids_unique() {
    Set<String> ids = new HashSet<>();
    for (JsonNode exam : doc.path("exams")) {
      assertThat(ids.add(exam.path("id").asText())).as("unique id").isTrue();
      assertThat(exam.path("discipline").asText()).isNotBlank();
      assertThat(exam.path("groups")).isNotEmpty();
      assertThat(exam.path("examiners")).isNotEmpty();
      assertThat(exam.path("students").asInt()).isPositive();
      assertThat(exam.path("form").asText("WRITTEN")).isIn(FORMS);
      assertThat(exam.path("roomType").asText("LECTURE_HALL")).isIn(ROOM_TYPES);
      int hours = exam.path("durationHours").asInt(3);
      assertThat(hours).isBetween(1, 6);
      for (JsonNode start : session.path("startTimes")) {
        assertThat(end(LocalTime.parse(start.asText()), hours)).isBeforeOrEqualTo(DAY_END);
      }
    }
    assertThat(ids).hasSizeGreaterThanOrEqualTo(10);
  }

  @Test
  void named_rooms_exist_in_the_catalog_with_the_required_type() {
    Map<String, Room> catalog = new HashMap<>();
    Fixtures.rooms().forEach(room -> catalog.put(room.id(), room));
    for (JsonNode exam : doc.path("exams")) {
      List<String> named = new ArrayList<>();
      exam.path("rooms").forEach(room -> named.add(room.asText()));
      if (exam.path("fixed").has("room")) {
        named.add(exam.path("fixed").path("room").asText());
      }
      for (String id : named) {
        assertThat(catalog).containsKey(id);
        assertThat(catalog.get(id).type().name()).isEqualTo(exam.path("roomType").asText());
        assertThat(catalog.get(id).capacity())
            .isGreaterThanOrEqualTo(exam.path("students").asInt());
      }
    }
  }

  @Test
  void fixed_exams_sit_on_an_exam_day_at_a_start_time() {
    Set<String> starts = new HashSet<>();
    session.path("startTimes").forEach(start -> starts.add(start.asText()));
    int fixed = 0;
    for (JsonNode exam : doc.path("exams")) {
      if (exam.has("fixed")) {
        fixed++;
        assertThat(examDays()).contains(LocalDate.parse(exam.path("fixed").path("date").asText()));
        assertThat(starts).contains(exam.path("fixed").path("start").asText());
      }
    }
    assertThat(fixed).isPositive();
  }

  @Test
  void a_sitting_is_one_discipline_split_over_rooms() {
    Map<String, Set<String>> disciplines = new HashMap<>();
    Map<String, Integer> sizes = new HashMap<>();
    for (JsonNode exam : doc.path("exams")) {
      if (exam.has("sitting")) {
        String sitting = exam.path("sitting").asText();
        disciplines
            .computeIfAbsent(sitting, s -> new HashSet<>())
            .add(exam.path("discipline").asText());
        sizes.merge(sitting, 1, Integer::sum);
      }
    }
    assertThat(disciplines).isNotEmpty();
    disciplines.values().forEach(names -> assertThat(names).hasSize(1));
    sizes.values().forEach(size -> assertThat(size).isGreaterThan(1));
  }

  @Test
  void preferences_cover_every_kind_and_name_examiners() {
    Set<String> examiners = new HashSet<>();
    doc.path("exams")
        .forEach(exam -> exam.path("examiners").forEach(t -> examiners.add(t.asText())));
    Set<String> kinds = new HashSet<>();
    for (JsonNode preference : doc.path("teacherPreferences")) {
      assertThat(examiners).contains(preference.path("teacher").asText());
      kinds.add(preference.path("kind").asText());
      preference
          .path("dates")
          .forEach(date -> assertThat(examDays()).contains(LocalDate.parse(date.asText())));
    }
    assertThat(kinds).isEqualTo(PREFERENCE_KINDS);
  }

  @Test
  void non_exam_days_are_inside_the_session_and_not_exam_days() {
    for (JsonNode day : doc.path("nonExamDays")) {
      LocalDate date = LocalDate.parse(day.asText());
      assertThat(date).isBetween(first(), last());
      assertThat(examDays()).doesNotContain(date);
    }
  }

  /** Exam days as the spec defines them: session dates on allowed weekdays, minus closed days. */
  private static List<LocalDate> examDays() {
    Set<DayOfWeek> weekdays = new HashSet<>();
    session.path("weekdays").forEach(day -> weekdays.add(DayOfWeek.valueOf(day.asText())));
    Set<LocalDate> closed = new HashSet<>();
    doc.path("nonExamDays").forEach(day -> closed.add(LocalDate.parse(day.asText())));
    return first()
        .datesUntil(last().plusDays(1))
        .filter(date -> weekdays.contains(date.getDayOfWeek()))
        .filter(date -> !closed.contains(date))
        .toList();
  }

  /** Academic hours of 45 minutes with 15-minute breaks between them. */
  private static LocalTime end(LocalTime start, int hours) {
    return start.plusMinutes(hours * 45L + (hours - 1) * 15L);
  }

  private static LocalDate first() {
    return LocalDate.parse(session.path("firstDay").asText());
  }

  private static LocalDate last() {
    return LocalDate.parse(session.path("lastDay").asText());
  }
}
