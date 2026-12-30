package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalToIgnoringCase;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * The HTML export of an exam schedule (F12): the same places as the list of exams, filters, access
 * and a moved exam. The schedules are stored without solving, on the synthetic session. Tests
 * without {@code @TestSecurity} call as an anonymous visitor (Q004).
 */
@QuarkusTest
@Tag("component")
class ExamExportResourceTest {

  private static final String SCHEDULES = "/api/exam-schedules/";
  private static final String GROUP_1 = "Софтуерни и интернет технологии 2к. 1";
  private static final String NOTHING = "Няма изпити, отговарящи на търсенето.";
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  @Inject ExamStore store;

  private static Map<String, Object> place(String exam, String date, String start, String room) {
    return Map.of("examId", exam, "date", date, "start", start, "roomId", room);
  }

  private static ObjectNode document() throws Exception {
    return (ObjectNode) Fixtures.mapper().readTree(ExamSchedulesResourceTest.synthetic());
  }

  /** A solved draft of the session; sit2-db has no place, the rooms are of the seeded catalogue. */
  private UUID draft(ObjectNode document) throws Exception {
    List<Map<String, Object>> places =
        List.of(
            place("sit2-networks", "2027-01-27", "08:00", "517 Е"),
            place("sit2-math", "2027-02-02", "13:30", "517 Е"),
            place("sit2-english-1", "2027-02-05", "08:00", "301 ТВ"),
            place("sit2-english-2", "2027-02-05", "13:30", "301 ТВ"),
            place("sit2-oop-1", "2027-02-08", "08:00", "301 ТВ"),
            place("sit2-oop-2", "2027-02-08", "08:00", "517 Е"),
            place("kst3-os", "2027-01-26", "08:00", "517 Е"),
            place("kst3-algorithms", "2027-02-03", "08:00", "517 Е"),
            place("kst3-microprocessors", "2027-02-09", "08:00", "301 ТВ"),
            place("kst3-graphics", "2027-02-12", "08:00", "301 ТВ"));
    UUID session = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    store.saveSession(new ExamStore.StoredSession(session, "Експорт", at, 11, document.toString()));
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, session, at, 1, 11));
    store.finish(
        id,
        RunStatus.SOLVED,
        at,
        "0hard/0soft",
        Fixtures.mapper().writeValueAsString(places),
        null,
        1);
    return id;
  }

  private UUID draft() throws Exception {
    return draft(document());
  }

  private UUID published() throws Exception {
    UUID id = draft();
    store.transition(id, Publication.Action.PUBLISH, "maria", at());
    return id;
  }

  private UUID cancelled() throws Exception {
    UUID id = published();
    store.transition(id, Publication.Action.CANCEL, "maria", at());
    return id;
  }

  private static OffsetDateTime at() {
    return OffsetDateTime.now();
  }

  private static String export(UUID id, String... filters) {
    var request = given();
    for (int i = 0; i < filters.length; i += 2) {
      request.queryParam(filters[i], filters[i + 1]);
    }
    return request.get(SCHEDULES + id + "/export").then().statusCode(200).extract().asString();
  }

  private static int status(UUID id) {
    return given().get(SCHEDULES + id + "/export").statusCode();
  }

  private static List<Map<String, Object>> exams(UUID id) {
    return given().get(SCHEDULES + id + "/exams").then().statusCode(200).extract().path("$");
  }

  private static int count(String html, String part) {
    return html.split(java.util.regex.Pattern.quote(part), -1).length - 1;
  }

  private static String cells(Map<String, Object> exam) {
    LocalTime start = LocalTime.parse((String) exam.get("start"));
    return "<td>"
        + DAY.format(LocalDate.parse((String) exam.get("date")))
        + "</td><td>"
        + exam.get("room")
        + "</td><td>"
        + (start.getMinute() == 0 ? "" + start.getHour() : start.toString())
        + "</td>";
  }

  @Test
  void a_published_schedule_is_a_standalone_html_file_for_everybody() throws Exception {
    String html =
        given()
            .get(SCHEDULES + published() + "/export")
            .then()
            .statusCode(200)
            .contentType(ContentType.HTML)
            .header("Content-Type", equalToIgnoringCase("text/html;charset=UTF-8"))
            .extract()
            .asString();
    assertThat(html)
        .startsWith("<!DOCTYPE html>\n<html lang=\"bg\">")
        .contains("<title>ИЗПИТНА СЕСИЯ – редовно обучение</title>")
        .contains("<p>уч. 2026/2027 г., зимен семестър</p>")
        .contains("<p>25.01.2027 – 12.02.2027 г.</p>")
        .doesNotContain("http", "src=", "href=");
  }

  @Test
  void every_exam_has_the_date_hour_and_room_of_the_list_in_the_table_of_each_group()
      throws Exception {
    UUID id = published();
    String html = export(id);
    List<Map<String, Object>> exams = exams(id);
    assertThat(exams).hasSize(11);
    for (Map<String, Object> exam : exams) {
      String names =
          "<td class=\"text\">"
              + exam.get("discipline")
              + "</td><td class=\"text\">"
              + String.join(", ", strings(exam.get("examiners")))
              + "</td>";
      if (exam.get("date") == null) {
        assertThat(html.substring(html.indexOf("Неразпределени изпити"))).contains(names);
      } else {
        assertThat(count(html, names + cells(exam) + "</tr>"))
            .as("%s", exam.get("id"))
            .isEqualTo(strings(exam.get("groups")).size());
      }
    }
    assertThat(count(html, "<table class=\"unplaced\">")).isEqualTo(1);
  }

  @SuppressWarnings("unchecked")
  private static List<String> strings(Object list) {
    return (List<String>) list;
  }

  @Test
  void the_filters_are_the_texts_of_the_list_and_narrow_each_other() throws Exception {
    UUID id = published();
    String group = export(id, "group", GROUP_1);
    assertThat(count(group, "<table class=\"group\">")).isEqualTo(1);
    assertThat(group).contains("Неразпределени изпити");

    Map<String, Object> math =
        exams(id).stream().filter(e -> e.get("id").equals("sit2-math")).findFirst().orElseThrow();
    String teacher = strings(math.get("examiners")).getFirst();
    String both = export(id, "group", GROUP_1, "teacher", teacher);
    assertThat(count(both, "<table class=\"group\">")).isEqualTo(1);
    assertThat(both).contains(cells(math));
    assertThat(both.length()).isLessThan(group.length());

    assertThat(export(id, "teacher", "Няма Такъв")).contains(NOTHING).doesNotContain("<table");
    assertThat(export(id, "group", "", "teacher", " ")).isEqualTo(export(id));
  }

  @Test
  void a_session_without_a_year_has_no_line_for_it() throws Exception {
    ObjectNode document = document();
    ((ObjectNode) document.required("session")).remove("academicYear");
    UUID id = draft(document);
    store.transition(id, Publication.Action.PUBLISH, "maria", at());
    assertThat(export(id)).doesNotContain("уч.", "null").contains("25.01.2027 – 12.02.2027 г.");
  }

  @Test
  void without_login_a_draft_a_cancelled_and_an_unknown_schedule_are_401() throws Exception {
    assertThat(status(draft())).isEqualTo(401);
    assertThat(status(cancelled())).isEqualTo(401);
    assertThat(status(UUID.randomUUID())).isEqualTo(401);
  }

  @Test
  @TestSecurity(user = "petar", roles = "student")
  void another_role_gets_403_for_them_and_reads_a_published_one() throws Exception {
    assertThat(status(draft())).isEqualTo(403);
    assertThat(status(cancelled())).isEqualTo(403);
    assertThat(status(UUID.randomUUID())).isEqualTo(403);
    assertThat(status(published())).isEqualTo(200);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void staff_read_a_draft_and_get_404_for_an_unknown_id() throws Exception {
    assertThat(status(draft())).isEqualTo(200);
    given()
        .get(SCHEDULES + UUID.randomUUID() + "/export")
        .then()
        .statusCode(404)
        .contentType(ContentType.JSON)
        .body("detail", containsString("Няма"));
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_next_export_shows_the_new_place_of_a_moved_exam() throws Exception {
    UUID id = draft();
    String before = "<td>12.02.2027</td><td>301 ТВ</td><td>8</td>";
    String after = "<td>11.02.2027</td><td>301 ТВ</td><td>13:30</td>";
    assertThat(export(id)).contains(before).doesNotContain(after);
    int version = given().get(SCHEDULES + id).then().extract().path("version");
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "examId",
                "kst3-graphics",
                "date",
                "2027-02-11",
                "start",
                "13:30",
                "version",
                version))
        .post(SCHEDULES + id + "/moves")
        .then()
        .statusCode(200);
    assertThat(export(id)).contains(after).doesNotContain(before);
  }
}
