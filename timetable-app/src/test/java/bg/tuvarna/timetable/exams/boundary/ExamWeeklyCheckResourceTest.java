package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.control.ExamSessionInput;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * Exam runs in the term around the newest published weekly timetable (F5, F6, F8, F13, F15): one
 * class on Mondays from 07:30 to 09:00 of ИВАН ПЕТРОВ ИВАНОВ, who is an examiner too.
 */
@QuarkusTest
@Tag("component")
class ExamWeeklyCheckResourceTest {

  private static final String SCHEDULES = ExamSchedulesResourceTest.SCHEDULES + "/";

  /** A Monday of the term. */
  private static final String IN_TERM = "2026-10-05";

  private static final String AFTER_TERM = "2027-03-08";

  @Inject ExamStore store;
  @Inject ExamScheduleService exams;
  @Inject DatasetService datasets;
  @Inject TimetableService timetables;
  @Inject TimetableStore runs;
  @Inject SettingsStore settings;

  private final List<UUID> published = new ArrayList<>();

  /** The room of the weekly class, and another one that is free. */
  private String occupied;

  private String free;

  /** Other tests must not find the timetables of this one. */
  @AfterEach
  void withdraw() {
    published.stream()
        .filter(id -> timetables.find(id).orElseThrow().isPublic())
        .forEach(timetables::cancel);
  }

  /** A solved draft of an import of its own, with one placed class. */
  private UUID draft(String name) throws Exception {
    UUID dataset = datasets.importExport(Fixtures.overloadedExport(), name).id();
    UUID id = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    runs.create(new TimetableRun(id, dataset, RunStatus.SOLVING, at, null, 1, 16, 16, null, null));
    Lesson lesson = timetables.assignments(id).orElseThrow().getLessons().getFirst();
    occupied = lesson.getCandidateRooms().get(0).id();
    free = lesson.getCandidateRooms().get(1).id();
    String places =
        Fixtures.mapper()
            .writeValueAsString(
                List.of(
                    Map.of(
                        "lessonId",
                        lesson.getId(),
                        "day",
                        "MONDAY",
                        "startHour",
                        1,
                        "roomId",
                        occupied)));
    runs.finish(id, RunStatus.SOLVED, at, "0hard/0soft", places, null);
    return id;
  }

  private UUID publish(UUID id) {
    assertThat(timetables.publish(id)).isPresent();
    published.add(id);
    return id;
  }

  /** A session of one day with one exam of the teacher of the class and of an unknown examiner. */
  private UUID session(String day, String startTimes, String fixed) throws Exception {
    String document =
        """
        {"synthetic": true, "session": {"kind": "REGULAR", "studyForm": "PART_TIME",
          "firstDay": "%1$s", "lastDay": "%1$s", "startTimes": [%2$s]},
         "exams": [{"id": "e1", "discipline": "Бази данни",
          "examiners": ["доц. И. Иванов", "гл.ас. Н. Непознат"], "students": 10,
          "groups": [{"specialty": "СИТ", "course": 2, "group": "1"}],
          "roomType": "COMPUTER_LAB", "rooms": ["%3$s", "%4$s"]%5$s}]}
        """
            .formatted(day, startTimes, occupied, free, fixed);
    return exams
        .importSession(Fixtures.mapper().readValue(document, ExamSessionInput.class), "В семестъра")
        .id();
  }

  private UUID solved(UUID session) throws InterruptedException {
    UUID id = exams.start(session, 1).orElseThrow().id();
    awaitSolved(id);
    return id;
  }

  private void awaitSolved(UUID id) throws InterruptedException {
    for (int i = 0; i < 300 && status(id) == RunStatus.SOLVING; i++) {
      Thread.sleep(100);
    }
    assertThat(status(id)).isEqualTo(RunStatus.SOLVED);
  }

  private RunStatus status(UUID id) {
    return exams.find(id).orElseThrow().status();
  }

  private static JsonPath get(UUID id, String part) {
    return given().get(SCHEDULES + id + part).then().statusCode(200).extract().jsonPath();
  }

  private static Map<String, Object> check(UUID id) {
    return get(id, "/weekly-check").getMap("$");
  }

  /** What must not change after the run: score, violations and weekly check, also recalculated. */
  private List<Object> read(UUID id) {
    return List.of(
        get(id, "").getString("score"),
        String.valueOf(exams.schedule(id).orElseThrow().getScore()),
        get(id, "/violations").getList("$"),
        check(id));
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_check_is_the_same_while_solving_solved_published_and_cancelled() throws Exception {
    UUID timetable = publish(draft("Зимен 2026"));
    UUID id = exams.start(session(IN_TERM, "\"08:00\"", ""), 30).orElseThrow().id();

    Map<String, Object> solving = check(id);
    assertThat(status(id)).isEqualTo(RunStatus.SOLVING);
    given()
        .get(SCHEDULES + id + "/weekly-check")
        .then()
        .statusCode(200)
        .body("state", equalTo("CHECKED"))
        .body("timetableId", equalTo(timetable.toString()))
        .body("timetableName", equalTo("Зимен 2026"))
        .body("publishedAt", notNullValue())
        .body("classes", equalTo(1))
        .body("uncheckedExaminers.name", contains("гл.ас. Н. Непознат"))
        .body("uncheckedExaminers.reason", contains("NOT_FOUND"));

    exams.stop(id);
    awaitSolved(id);
    assertThat(check(id)).isEqualTo(solving);
    given().post(SCHEDULES + id + "/publish").then().statusCode(200);
    assertThat(check(id)).isEqualTo(solving);
    given().post(SCHEDULES + id + "/cancel").then().statusCode(200);
    assertThat(check(id)).isEqualTo(solving);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_exam_gets_the_free_room_at_the_only_hour() throws Exception {
    publish(draft("Зимен"));

    UUID id = solved(session(IN_TERM, "\"08:00\"", ""));

    assertThat(get(id, "/exams").getList("room")).isEqualTo(List.of(free));
    assertThat(get(id, "/violations").getList("rule")).contains("E18").doesNotContain("E17");
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_timetable_published_last_counts_also_when_it_was_created_first() throws Exception {
    UUID older = draft("Първи внос");
    UUID newer = draft("Втори внос");
    publish(newer);
    publish(older);
    draft("Чернова");
    assertThat(timetables.cancel(publish(draft("Отменен")))).isPresent();

    UUID id = solved(session(IN_TERM, "\"08:00\"", ""));

    assertThat(check(id))
        .containsEntry("timetableId", older.toString())
        .containsEntry("timetableName", "Първи внос");
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_session_after_the_last_teaching_week_has_no_classes_and_names_the_timetable()
      throws Exception {
    UUID timetable = publish(draft("Зимен"));

    assertThat(check(solved(session(AFTER_TERM, "\"08:00\"", ""))))
        .containsEntry("state", "NO_CLASSES")
        .containsEntry("timetableId", timetable.toString())
        .containsEntry("classes", 0)
        .containsEntry("uncheckedExaminers", List.of());
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_solved_run_stays_the_same_when_the_weekly_timetable_or_the_term_start_changes()
      throws Exception {
    UUID timetable = publish(draft("Зимен"));
    String fixed =
        ", \"fixed\": {\"date\": \"%s\", \"start\": \"08:00\", \"room\": \"%s\"}"
            .formatted(IN_TERM, occupied);
    UUID id = solved(session(IN_TERM, "\"08:00\"", fixed));
    List<Object> before = read(id);
    assertThat(before.get(1)).as("recalculated score").isEqualTo(before.get(0));
    given()
        .get(SCHEDULES + id + "/violations")
        .then()
        .body("find { it.rule == 'E17' }.hard", equalTo(true))
        .body("find { it.rule == 'E17' }.examples[0]", containsString("Дисциплина 1"))
        .body("find { it.rule == 'E17' }.examples[0]", containsString(occupied));

    assertThat(timetables.cancel(timetable)).isPresent();
    assertThat(read(id)).isEqualTo(before);
    publish(draft("Друг"));
    assertThat(read(id)).isEqualTo(before);
    LocalDate termStart = settings.termStart();
    try {
      settings.saveTermStart(LocalDate.of(2027, 2, 15));
      assertThat(read(id)).isEqualTo(before);
    } finally {
      settings.saveTermStart(termStart);
    }
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_preview_of_a_move_lists_the_weekly_class_of_the_room_and_of_the_examiner()
      throws Exception {
    publish(draft("Зимен"));
    UUID id = solved(session(IN_TERM, "\"08:00\", \"13:00\"", ""));
    assertThat(get(id, "/exams").getList("start")).isEqualTo(List.of("13:00"));

    JsonPath intoTheClass = preview(id, occupied);
    assertThat(intoTheClass.getMap("changes.find { it.rule == 'E17' }"))
        .containsEntry("worse", true)
        .containsEntry("hard", true);
    JsonPath whileTeaching = preview(id, free);
    assertThat(whileTeaching.getMap("changes.find { it.rule == 'E18' }"))
        .containsEntry("worse", true)
        .containsEntry("hard", false);
    assertThat(whileTeaching.getList("changes.rule")).doesNotContain("E17");
  }

  private static JsonPath preview(UUID id, String room) {
    return given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "examId", "e1", "date", IN_TERM, "start", "08:00", "roomId", room, "version", 0,
                "preview", true))
        .post(SCHEDULES + id + "/moves")
        .then()
        .statusCode(200)
        .extract()
        .jsonPath();
  }

  /** A solved run as it was stored before the column: in the room of the class, at its hour. */
  private UUID oldRun() throws Exception {
    UUID id = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    store.create(ExamRun.started(id, session(IN_TERM, "\"08:00\"", ""), at, 1, 1));
    String placement =
        "[{\"examId\": \"e1\", \"date\": \"%s\", \"start\": \"08:00\", \"roomId\": \"%s\"}]"
            .formatted(IN_TERM, occupied);
    store.finish(id, RunStatus.SOLVED, at, "0hard/0soft", placement, null, 0);
    return id;
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_run_from_before_the_column_opens_as_before_and_is_not_recorded() throws Exception {
    UUID timetable = draft("Зимен");
    UUID id = oldRun();
    List<Object> before = read(id);

    publish(timetable);

    assertThat(read(id)).isEqualTo(before);
    assertThat(get(id, "/violations").getList("rule")).doesNotContain("E17", "E18");
    assertThat(check(id))
        .isEqualTo(Map.of("state", "NOT_RECORDED", "classes", 0, "uncheckedExaminers", List.of()));
  }

  @Test
  @TestSecurity(user = "ivan", roles = "admin")
  void admin_reads_the_check_and_an_unknown_schedule_is_404() throws Exception {
    draft("Зимен");
    assertThat(check(oldRun())).containsEntry("state", "NOT_RECORDED");
    given().get(SCHEDULES + UUID.randomUUID() + "/weekly-check").then().statusCode(404);
  }

  @Test
  void the_check_needs_a_login_also_when_published() throws Exception {
    draft("Зимен");
    UUID id = oldRun();
    exams.publish(id, "maria");
    given().get(SCHEDULES + id).then().statusCode(200);
    given().get(SCHEDULES + id + "/weekly-check").then().statusCode(401);
  }

  @Test
  @TestSecurity(user = "student", roles = "student")
  void the_check_is_forbidden_to_other_roles_also_when_published() throws Exception {
    draft("Зимен");
    UUID id = oldRun();
    exams.publish(id, "maria");
    given().get(SCHEDULES + id).then().statusCode(200);
    given().get(SCHEDULES + id + "/weekly-check").then().statusCode(403);
  }
}
