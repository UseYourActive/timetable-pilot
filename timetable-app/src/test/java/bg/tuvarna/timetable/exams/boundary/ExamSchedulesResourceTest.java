package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.control.ExamSessionInput;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import java.io.IOException;
import java.nio.file.Files;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * The whole exam path through the API on the synthetic session: import, generate, read, explain,
 * publish and cancel (F8, F13, F14, F15), with the role checks of Q004.
 */
@QuarkusTest
@Tag("component")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ExamSchedulesResourceTest {

  static final String SESSIONS = "/api/exam-sessions";
  static final String SCHEDULES = "/api/exam-schedules";

  @Inject ExamStore store;
  @Inject ExamScheduleService service;
  @Inject CalendarStore calendar;
  @Inject SessionFactory hibernate;

  /** A published and a draft schedule, made through the service as staff would. */
  private UUID[] publishedAndDraft() throws Exception {
    var input =
        Fixtures.mapper()
            .readValue(synthetic(), bg.tuvarna.timetable.exams.control.ExamSessionInput.class);
    UUID sessionId = service.importSession(input, null).id();
    UUID published = solvedByService(sessionId);
    service.publish(published, "maria");
    return new UUID[] {published, solvedByService(sessionId)};
  }

  private UUID solvedByService(UUID sessionId) throws InterruptedException {
    UUID id = service.start(sessionId, 1).orElseThrow().id();
    for (int i = 0; i < 60 && service.find(id).orElseThrow().status() == RunStatus.SOLVING; i++) {
      Thread.sleep(500);
    }
    assertThat(service.find(id).orElseThrow().status()).isEqualTo(RunStatus.SOLVED);
    return id;
  }

  static String synthetic() {
    try {
      return Files.readString(Fixtures.locateFile("data/synthetic/exam-session-regular.json"));
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  static UUID importSession() {
    return UUID.fromString(
        given()
            .contentType(ContentType.JSON)
            .body(synthetic())
            .queryParam("name", "Зимна сесия")
            .post(SESSIONS)
            .then()
            .statusCode(201)
            .body("name", equalTo("Зимна сесия"))
            .body("kind", equalTo("REGULAR"))
            .body("studyForm", equalTo("FULL_TIME"))
            .body("firstDay", equalTo("2027-01-25"))
            .body("exams", equalTo(11))
            .extract()
            .path("id"));
  }

  static UUID solvedSchedule(UUID sessionId) throws InterruptedException {
    UUID id =
        UUID.fromString(
            given()
                .contentType(ContentType.JSON)
                .body("{\"sessionId\":\"" + sessionId + "\",\"timeLimitSeconds\":2}")
                .post(SCHEDULES)
                .then()
                .statusCode(202)
                .body("status", equalTo("SOLVING"))
                .body("sessionId", equalTo(sessionId.toString()))
                .body("exams", equalTo(11))
                .extract()
                .path("id"));
    for (int i = 0; i < 60; i++) {
      String status =
          given().get(SCHEDULES + "/" + id).then().statusCode(200).extract().path("status");
      if (!"SOLVING".equals(status)) {
        assertThat(status).isEqualTo("SOLVED");
        return id;
      }
      Thread.sleep(500);
    }
    throw new AssertionError("Exam run " + id + " did not finish");
  }

  @Test
  @Order(1)
  @TestSecurity(user = "maria", roles = "staff")
  void staff_import_generate_read_explain_publish_and_cancel() throws InterruptedException {
    UUID sessionId = importSession();
    given().get(SESSIONS).then().statusCode(200).body("id", hasItem(sessionId.toString()));

    UUID id = solvedSchedule(sessionId);
    given()
        .get(SCHEDULES + "/" + id)
        .then()
        .statusCode(200)
        .body("publication", equalTo("DRAFT"))
        .body("score", notNullValue())
        .body("unassigned", equalTo(0))
        .body("finishedAt", notNullValue());
    assertThat(store.eventTypes(id)).containsExactly("exam-planning-finished");

    given()
        .get(SCHEDULES + "/" + id + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(11))
        .body("date", everyItem(notNullValue()))
        .body("room", everyItem(notNullValue()))
        .body("id", hasItem("sit2-math"));
    given()
        .get(SCHEDULES + "/" + id + "/violations")
        .then()
        .statusCode(200)
        .body("rule", everyItem(containsString("E")));

    given()
        .post(SCHEDULES + "/" + id + "/publish")
        .then()
        .statusCode(200)
        .body("publication", equalTo("PUBLISHED"))
        .body("publishedBy", equalTo("maria"))
        .body("publishedAt", notNullValue());
    given().post(SCHEDULES + "/" + id + "/publish").then().statusCode(409);

    UUID newer = solvedSchedule(sessionId);
    given().post(SCHEDULES + "/" + newer + "/publish").then().statusCode(200);
    given()
        .get(SCHEDULES + "/" + id)
        .then()
        .body("publication", equalTo("CANCELLED"))
        .body("cancelledBy", equalTo("maria"));
    given().get(SCHEDULES).then().body("id", not(hasItem(id.toString())));
    given()
        .queryParam("includeCancelled", true)
        .get(SCHEDULES)
        .then()
        .body("id", hasItem(id.toString()));

    given()
        .post(SCHEDULES + "/" + newer + "/cancel")
        .then()
        .statusCode(200)
        .body("publication", equalTo("CANCELLED"));
    given()
        .post(SCHEDULES + "/" + newer + "/stop")
        .then()
        .statusCode(200)
        .body("status", equalTo("SOLVED"));
  }

  @Test
  @Order(2)
  @TestSecurity(user = "ivan", roles = "admin")
  void admin_may_do_what_staff_may() throws InterruptedException {
    UUID id = solvedSchedule(importSession());
    given().get(SCHEDULES + "/" + id + "/exams").then().statusCode(200);
    given().get(SCHEDULES + "/" + id + "/violations").then().statusCode(200);
    given().get(SESSIONS).then().statusCode(200);
    given().post(SCHEDULES + "/" + id + "/stop").then().statusCode(200);
    given()
        .post(SCHEDULES + "/" + id + "/publish")
        .then()
        .statusCode(200)
        .body("publishedBy", equalTo("ivan"));
    given().post(SCHEDULES + "/" + id + "/cancel").then().statusCode(200);
  }

  @Test
  @Order(3)
  void anonymous_sees_only_published_schedules_and_changes_nothing() {
    List<String> publications =
        given().get(SCHEDULES).then().statusCode(200).extract().path("publication");
    assertThat(publications).allMatch("PUBLISHED"::equals);

    UUID any = UUID.randomUUID();
    given().contentType(ContentType.JSON).body(synthetic()).post(SESSIONS).then().statusCode(401);
    given().get(SESSIONS).then().statusCode(401);
    given()
        .contentType(ContentType.JSON)
        .body("{\"sessionId\":\"" + any + "\"}")
        .post(SCHEDULES)
        .then()
        .statusCode(401);
    given().post(SCHEDULES + "/" + any + "/stop").then().statusCode(401);
    given().post(SCHEDULES + "/" + any + "/publish").then().statusCode(401);
    given().post(SCHEDULES + "/" + any + "/cancel").then().statusCode(401);
    // An unknown schedule answers like a draft, so the answer never tells that a draft exists.
    given().get(SCHEDULES + "/" + any).then().statusCode(401);
  }

  @Test
  @Order(4)
  void anonymous_reads_a_published_schedule_but_not_a_draft() throws Exception {
    UUID[] ids = publishedAndDraft();
    UUID published = ids[0];
    UUID draft = ids[1];

    given()
        .get(SCHEDULES + "/" + published)
        .then()
        .statusCode(200)
        .body("publication", equalTo("PUBLISHED"));
    given()
        .get(SCHEDULES + "/" + published + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(11));
    given().get(SCHEDULES + "/" + published + "/violations").then().statusCode(200);
    given()
        .get(SCHEDULES)
        .then()
        .body("id", hasItem(published.toString()))
        .body("id", not(hasItem(draft.toString())));

    given().get(SCHEDULES + "/" + draft).then().statusCode(401);
    given().get(SCHEDULES + "/" + draft + "/exams").then().statusCode(401);
    given().get(SCHEDULES + "/" + draft + "/violations").then().statusCode(401);
  }

  @Test
  @Order(5)
  @TestSecurity(user = "student", roles = "student")
  void a_login_without_a_role_of_ours_is_forbidden() {
    UUID any = UUID.randomUUID();
    given().contentType(ContentType.JSON).body(synthetic()).post(SESSIONS).then().statusCode(403);
    given().get(SESSIONS).then().statusCode(403);
    given().post(SCHEDULES + "/" + any + "/publish").then().statusCode(403);
    given().get(SCHEDULES).then().statusCode(200);
  }

  @Test
  @Order(6)
  @TestSecurity(user = "maria", roles = "staff")
  void wrong_input_is_400_and_names_the_field() {
    String noFirstDay = synthetic().replace("\"firstDay\": \"2027-01-25\",", "");
    given()
        .contentType(ContentType.JSON)
        .body(noFirstDay)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body(containsString("firstDay"));

    String badDate = synthetic().replace("\"2027-01-25\"", "\"25.01.2027\"");
    given()
        .contentType(ContentType.JSON)
        .body(badDate)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("detail", containsString("session.firstDay"));

    String badKind = synthetic().replace("\"kind\": \"REGULAR\"", "\"kind\": \"FINAL\"");
    given()
        .contentType(ContentType.JSON)
        .body(badKind)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("detail", containsString("session.kind"));

    String badTime = synthetic().replace("\"08:00\"", "\"8 o'clock\"");
    given()
        .contentType(ContentType.JSON)
        .body(badTime)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body(containsString("startTimes"));

    String reversed =
        synthetic().replace("\"lastDay\": \"2027-02-12\"", "\"lastDay\": \"2027-01-01\"");
    given()
        .contentType(ContentType.JSON)
        .body(reversed)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("detail", containsString("lastDay"));

    given()
        .contentType(ContentType.JSON)
        .body("{\"timeLimitSeconds\":2}")
        .post(SCHEDULES)
        .then()
        .statusCode(400)
        .body(containsString("sessionId"));
    given()
        .contentType(ContentType.JSON)
        .body("{\"sessionId\":\"" + UUID.randomUUID() + "\"}")
        .post(SCHEDULES)
        .then()
        .statusCode(404);
  }

  private static final String FIXED_ROOM = "\"start\": \"08:00\", \"room\": \"517 Е\"";
  private static final String FIRST_ID = "\"id\": \"sit2-math\",";

  /** The synthetic session with one text replaced; fails when the text is not there. */
  private static String changed(String from, String to) {
    assertThat(synthetic()).contains(from);
    return synthetic().replace(from, to);
  }

  private static void refused(String document, String... named) {
    int before = given().get(SESSIONS).then().statusCode(200).extract().path("size()");
    String detail =
        given()
            .contentType(ContentType.JSON)
            .body(document)
            .post(SESSIONS)
            .then()
            .statusCode(400)
            .extract()
            .path("detail");
    assertThat(detail).contains(named);
    given().get(SESSIONS).then().statusCode(200).body("size()", equalTo(before));
  }

  @Test
  @Order(7)
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_fixed_room_or_regular_exam_is_400_and_nothing_is_stored() {
    String unknownRoom = changed(FIXED_ROOM, FIXED_ROOM.replace("517 Е", "999 ЯЯ"));
    refused(unknownRoom, "sit2-networks", "fixed.room", "999 ЯЯ");
    refused(
        changed(FIRST_ID, FIRST_ID + "\"resitOf\": \"no-such-exam\","),
        "sit2-math",
        "resitOf",
        "no-such-exam");
    refused(
        changed(FIRST_ID, FIRST_ID + "\"resitOf\": \"sit2-math\","),
        "Изпит sit2-math",
        "resitOf „sit2-math“");
  }

  @Test
  @Order(8)
  @TestSecurity(user = "maria", roles = "staff")
  void a_stored_session_with_an_unknown_fixed_room_still_opens_and_is_planned()
      throws InterruptedException {
    String document = changed(FIXED_ROOM, FIXED_ROOM.replace("517 Е", "999 ЯЯ"));
    UUID sessionId = UUID.randomUUID();
    store.saveSession(
        new ExamStore.StoredSession(sessionId, "Стара", OffsetDateTime.now(), 11, document));

    given().get(SESSIONS).then().statusCode(200).body("id", hasItem(sessionId.toString()));
    UUID id = solvedSchedule(sessionId);
    given()
        .get(SCHEDULES + "/" + id + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(11))
        .body("room", everyItem(notNullValue()));
  }

  @Test
  @Order(9)
  @TestSecurity(user = "maria", roles = "staff")
  void a_wish_of_an_unknown_teacher_is_imported_and_named_with_the_ignored_wishes()
      throws InterruptedException {
    String wishes = "\"teacherPreferences\": [";
    String document =
        changed(wishes, wishes + "{\"teacher\": \"Ивановв\", \"kind\": \"UNAVAILABLE\"},");
    String sessionId =
        given()
            .contentType(ContentType.JSON)
            .body(document)
            .post(SESSIONS)
            .then()
            .statusCode(201)
            .extract()
            .path("id");

    UUID id = solvedSchedule(UUID.fromString(sessionId));

    String url = SCHEDULES + "/" + id;
    Object before = json(url + "/exams");
    List<Map<String, Object>> ignored =
        given().get(url + "/ignored-wishes").then().statusCode(200).extract().path("$");
    assertThat(ignored)
        .filteredOn(one -> "Ивановв".equals(one.get("teacher")))
        .singleElement()
        .satisfies(one ->
            assertThat(one)
                .containsEntry("kind", "UNAVAILABLE")
                .containsEntry("wish", "Ивановв: не може всеки ден")
                .containsEntry("reason", "Преподавателят няма изпит в тази сесия")
                .doesNotContainKey("exam"));
    assertThat(json(url + "/exams")).isEqualTo(before);
  }

  private static final LocalDate MONDAY = LocalDate.of(2027, 3, 8);
  private static final LocalDate TUESDAY = MONDAY.plusDays(1);
  private static final LocalDate FRIDAY = MONDAY.plusDays(4);

  /** Five exams of one group on the five days of a week; each one may have a fixed slot. */
  private static String week(Map<Integer, String> fixed) {
    String exams =
        IntStream.rangeClosed(1, 5)
            .mapToObj(i ->
                """
                {"id": "e%d", "discipline": "Дисциплина %d", "examiners": ["T%d"], "students": 30,
                 "groups": [{"specialty": "СИТ", "course": 2, "group": "1"}]%s}
                """
                    .formatted(i, i, i, fixed.containsKey(i) ? ", \"fixed\": " + fixed.get(i) : ""))
            .collect(Collectors.joining(","));
    return """
    {"synthetic": true, "session": {"kind": "REGULAR", "studyForm": "FULL_TIME",
     "firstDay": "2027-03-08", "lastDay": "2027-03-12", "minDaysBetween": 1}, "exams": [%s]}
    """
        .formatted(exams);
  }

  private UUID importWeek(Map<Integer, String> fixed) throws IOException {
    var input = Fixtures.mapper().readValue(week(fixed), ExamSessionInput.class);
    return service.importSession(input, "Седмица").id();
  }

  /** What a visitor reads of a schedule: its status, exams and violations. */
  private static List<Object> read(UUID id) {
    return List.of(
        json(SCHEDULES + "/" + id),
        json(SCHEDULES + "/" + id + "/exams"),
        json(SCHEDULES + "/" + id + "/violations"));
  }

  private static Object json(String path) {
    return given().get(path).then().statusCode(200).extract().jsonPath().get("$");
  }

  /** The score of one rule, which is written with its level only: {@code -22soft}. */
  private static HardSoftScore oneLevel(String score) {
    return HardSoftScore.parseScore(score.endsWith("hard") ? score + "/0soft" : "0hard/" + score);
  }

  private static void assertScoreIsTheSumOfTheViolations(UUID id) {
    String score = given().get(SCHEDULES + "/" + id).then().extract().path("score");
    List<String> parts =
        given().get(SCHEDULES + "/" + id + "/violations").then().extract().path("score");
    HardSoftScore sum =
        parts.stream()
            .map(ExamSchedulesResourceTest::oneLevel)
            .reduce(HardSoftScore.ZERO, HardSoftScore::add);
    assertThat(sum).isEqualTo(HardSoftScore.parseScore(score)).isNotEqualTo(HardSoftScore.ZERO);
  }

  /** Publishes a week, closes its Tuesday and then all of it; every read stays the same. */
  private void assertStaysTheSameWhenItsDaysAreClosed(Map<Integer, String> fixed) throws Exception {
    UUID id = solvedByService(importWeek(fixed));
    service.publish(id, "maria");
    List<Object> before = read(id);
    given()
        .get(SCHEDULES + "/" + id + "/exams")
        .then()
        .body("date", hasItem(TUESDAY.toString()))
        .body("date", everyItem(notNullValue()))
        .body("start", everyItem(notNullValue()))
        .body("room", everyItem(notNullValue()));
    assertScoreIsTheSumOfTheViolations(id);
    List<NonTeachingDay> seeded = calendar.calendar().days();
    try {
      calendar.replace(List.of(NonTeachingDay.of("Ректорски ден", TUESDAY, null)));
      assertThat(read(id)).isEqualTo(before);
      assertScoreIsTheSumOfTheViolations(id);

      calendar.replace(List.of(new NonTeachingDay("Ваканция", MONDAY, FRIDAY)));
      assertThat(read(id)).isEqualTo(before);
      assertScoreIsTheSumOfTheViolations(id);
    } finally {
      calendar.replace(seeded);
    }
  }

  @Test
  @Order(10)
  void a_published_schedule_stays_the_same_when_its_days_become_non_teaching() throws Exception {
    assertStaysTheSameWhenItsDaysAreClosed(Map.of());
  }

  @Test
  @Order(11)
  void a_published_schedule_with_fixed_slots_stays_the_same_too() throws Exception {
    assertStaysTheSameWhenItsDaysAreClosed(
        Map.of(
            2, "{\"date\": \"2027-03-09\", \"start\": \"09:00\", \"room\": \"517 Е\"}",
            3, "{\"date\": \"2027-03-10\", \"start\": \"11:00\"}"));
    assertStaysTheSameWhenItsDaysAreClosed(
        Map.of(4, "{\"date\": \"2027-03-09\", \"start\": \"11:00\"}"));
  }

  @Test
  @Order(12)
  void a_new_run_places_no_exam_on_a_new_non_teaching_day() throws Exception {
    UUID session = importWeek(Map.of());
    UUID older = solvedByService(session);
    List<NonTeachingDay> seeded = calendar.calendar().days();
    try {
      calendar.replace(List.of(NonTeachingDay.of("Ректорски ден", TUESDAY, null)));
      UUID newer = solvedByService(session);

      assertThat(dates(older)).hasSize(5).contains(TUESDAY);
      assertThat(dates(newer)).hasSize(5).doesNotContain(TUESDAY);
    } finally {
      calendar.replace(seeded);
    }
  }

  private static void assertSession(UUID id, String kind, String form, String name) {
    Map<String, Object> one =
        given().get(SCHEDULES + "/" + id).then().statusCode(200).extract().path("$");
    Map<String, Object> listed =
        given()
            .get(SCHEDULES)
            .then()
            .statusCode(200)
            .extract()
            .path("find { it.id == '" + id + "' }");
    for (Map<String, Object> status : List.of(one, listed)) {
      assertThat(status)
          .containsEntry("kind", kind)
          .containsEntry("studyForm", form)
          .containsEntry("firstDay", "2027-01-25")
          .containsEntry("lastDay", "2027-02-12")
          .containsEntry("sessionName", name);
    }
  }

  private UUID solvedSession(String kind, String form, @Nullable String name) throws Exception {
    String document =
        changed("\"kind\": \"REGULAR\"", "\"kind\": \"" + kind + "\"")
            .replace("\"studyForm\": \"FULL_TIME\"", "\"studyForm\": \"" + form + "\"");
    var input = Fixtures.mapper().readValue(document, ExamSessionInput.class);
    return solvedByService(service.importSession(input, name).id());
  }

  @Test
  @Order(13)
  void a_visitor_reads_the_session_of_every_published_schedule_and_no_draft() throws Exception {
    UUID regular = solvedSession("REGULAR", "FULL_TIME", "Зимна сесия");
    UUID resit = solvedSession("RESIT", "PART_TIME", null);
    UUID draft = solvedSession("RESIT", "FULL_TIME", null);
    service.publish(regular, "maria");
    service.publish(resit, "maria");

    assertSession(regular, "REGULAR", "FULL_TIME", "Зимна сесия");
    assertSession(
        resit,
        "RESIT",
        "PART_TIME",
        "Поправителна сесия, задочно обучение, 25.01.2027 г.–12.02.2027 г.");
    given()
        .get(SCHEDULES)
        .then()
        .body("id", not(hasItem(draft.toString())))
        .body("sessionName", everyItem(notNullValue()))
        .body("kind", everyItem(notNullValue()))
        .body("studyForm", everyItem(notNullValue()))
        .body("firstDay", everyItem(notNullValue()))
        .body("lastDay", everyItem(notNullValue()));
  }

  @Test
  @Order(14)
  @TestSecurity(user = "maria", roles = "staff")
  void staff_read_the_session_of_a_draft_too() throws Exception {
    assertSession(
        solvedSession("REGULAR", "PART_TIME", "Задочници"), "REGULAR", "PART_TIME", "Задочници");
    assertSession(
        solvedSession("REGULAR", "FULL_TIME", null),
        "REGULAR",
        "FULL_TIME",
        "Редовна сесия, редовно обучение, 25.01.2027 г.–12.02.2027 г.");
  }

  @Test
  @Order(15)
  @TestSecurity(user = "maria", roles = "staff")
  void a_list_with_twenty_schedules_of_one_session_loads_each_session_once() throws Exception {
    UUID session = importWeek(Map.of());
    for (int i = 0; i < 20; i++) {
      UUID id = UUID.randomUUID();
      store.create(ExamRun.started(id, session, OffsetDateTime.now(), 1, 5));
      store.finish(id, RunStatus.FAILED, OffsetDateTime.now(), null, null, "x", 5);
    }
    Statistics statistics = hibernate.getStatistics();
    statistics.setStatisticsEnabled(true);
    try {
      statistics.clear();
      List<String> sessions =
          given().get(SCHEDULES).then().statusCode(200).extract().path("sessionId");
      long documents =
          statistics
              .getEntityStatistics("bg.tuvarna.timetable.exams.control.ExamSessionRow")
              .getLoadCount();

      assertThat(sessions.stream().filter(session.toString()::equals)).hasSize(20);
      assertThat(statistics.getQueries())
          .filteredOn(query -> query.contains("ExamSessionRow"))
          .singleElement()
          .extracting(statistics::getQueryStatistics)
          .satisfies(read -> {
            assertThat(read.getExecutionCount()).isEqualTo(1);
            assertThat(read.getExecutionRowCount()).isEqualTo(sessions.stream().distinct().count());
          });
      assertThat(documents).as("whole session documents loaded (#538)").isZero();
    } finally {
      statistics.setStatisticsEnabled(false);
    }
  }

  private List<LocalDate> dates(UUID id) {
    return service.schedule(id).orElseThrow().getExams().stream()
        .map(exam -> exam.assignedSlot().date())
        .toList();
  }

  /** A week in which every exam starts at 23:00 and so ends after midnight. */
  private static String lateWeek() {
    return week(Map.of())
        .replace("\"minDaysBetween\": 1", "\"minDaysBetween\": 1, \"startTimes\": [\"23:00\"]");
  }

  @Test
  @Order(13)
  @TestSecurity(user = "maria", roles = "staff")
  void an_exam_that_cannot_end_by_20_is_400_and_nothing_is_stored() {
    refused(lateWeek(), "Изпит e1", "20:00");
  }

  @Test
  @Order(14)
  @TestSecurity(user = "maria", roles = "staff")
  void a_duration_over_6_hours_is_400_names_the_field_and_nothing_is_stored() {
    int before = given().get(SESSIONS).then().statusCode(200).extract().path("size()");
    for (int hours : List.of(7, 20)) {
      given()
          .contentType(ContentType.JSON)
          .body(changed("\"durationHours\": 3,", "\"durationHours\": " + hours + ","))
          .post(SESSIONS)
          .then()
          .statusCode(400)
          .body(containsString("durationHours"));
    }
    given().get(SESSIONS).then().statusCode(200).body("size()", equalTo(before));
  }

  @Test
  @Order(15)
  @TestSecurity(user = "maria", roles = "staff")
  void a_schedule_stored_with_late_exams_still_opens_but_is_not_planned_again() {
    UUID sessionId = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    store.saveSession(new ExamStore.StoredSession(sessionId, "Късна", at, 5, lateWeek()));
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, sessionId, at, 1, 5));
    String placement =
        "[{\"examId\": \"e1\", \"date\": \"2027-03-09\", \"start\": \"23:00\", \"roomId\": \"517 Е\"}]";
    store.finish(id, RunStatus.SOLVED, at, "0hard/0soft", placement, null, 4);

    given().get(SESSIONS).then().statusCode(200).body("id", hasItem(sessionId.toString()));
    given()
        .get(SCHEDULES + "/" + id + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(5))
        .body("find { it.id == 'e1' }.start", equalTo("23:00"));
    given().get(SCHEDULES + "/" + id + "/violations").then().statusCode(200);
    given()
        .contentType(ContentType.JSON)
        .body("{\"sessionId\":\"" + sessionId + "\"}")
        .post(SCHEDULES)
        .then()
        .statusCode(400)
        .body("detail", containsString("Изпит e1"));
  }

  @Test
  @Order(16)
  @TestSecurity(user = "maria", roles = "staff")
  void a_session_over_366_days_is_400_and_nothing_is_stored() {
    String lastDay = "\"lastDay\": \"2027-03-12\"";
    String week = week(Map.of());
    assertThat(week).contains(lastDay);
    // 367 days, and the year 2927 typed for 2027.
    for (String end : List.of("2028-03-08", "2927-03-12")) {
      refused(
          week.replace(lastDay, "\"lastDay\": \"" + end + "\""),
          "Изпитна сесия",
          end,
          "най-много 366 дни");
    }

    given()
        .contentType(ContentType.JSON)
        .body(week.replace(lastDay, "\"lastDay\": \"2028-03-07\""))
        .post(SESSIONS)
        .then()
        .statusCode(201)
        .body("lastDay", equalTo("2028-03-07"));
  }

  /** A run of the week with the wishes; it is SOLVED with e1 on Monday at 09:00, or as given. */
  private UUID weekRun(String wishes, RunStatus status) {
    UUID sessionId = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    String document =
        week(Map.of())
            .replace("\"exams\":", "\"teacherPreferences\": [" + wishes + "], \"exams\":");
    store.saveSession(new ExamStore.StoredSession(sessionId, "Желания", at, 5, document));
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, sessionId, at, 1, 5));
    String placement =
        "[{\"examId\": \"e1\", \"date\": \"2027-03-08\", \"start\": \"09:00\", \"roomId\": \"517 Е\"}]";
    switch (status) {
      case SOLVED -> store.finish(id, status, at, "0hard/0soft", placement, null, 4);
      case FAILED -> store.finish(id, status, at, null, null, "x", 5);
      default -> {}
    }
    return id;
  }

  private static String wish(String teacher, String kind, String weekday) {
    return "{\"teacher\": \"%s\", \"kind\": \"%s\", \"weekdays\": [\"%s\"]}"
        .formatted(teacher, kind, weekday);
  }

  private static String ignoredWishes(UUID id) {
    return SCHEDULES + "/" + id + "/ignored-wishes";
  }

  @Test
  @Order(17)
  @TestSecurity(user = "maria", roles = "staff")
  void staff_read_the_wishes_a_placed_exam_does_not_meet_and_the_exams_stay_the_same() {
    UUID id =
        weekRun(
            wish("T1", "PREFERRED", "FRIDAY") + "," + wish("T1", "UNWANTED", "MONDAY"),
            RunStatus.SOLVED);
    Object before = json(SCHEDULES + "/" + id + "/exams");

    given()
        .get(ignoredWishes(id))
        .then()
        .statusCode(200)
        .body("size()", equalTo(2))
        .body("teacher", everyItem(equalTo("T1")))
        .body("exam", everyItem(containsString("Дисциплина 1")))
        .body("exam", everyItem(containsString("08.03.2027")))
        .body("reason", everyItem(containsString("Решателят не намери по-добрия час")))
        .body("find { it.kind == 'PREFERRED' }.wish", equalTo("T1: предпочита петък"))
        .body("find { it.kind == 'UNWANTED' }.wish", equalTo("T1: не желае понеделник"));

    assertThat(json(SCHEDULES + "/" + id + "/exams")).isEqualTo(before);
  }

  @Test
  @Order(18)
  @TestSecurity(user = "ivan", roles = "admin")
  void a_schedule_that_meets_every_wish_has_an_empty_list() {
    UUID id = weekRun(wish("T1", "PREFERRED", "MONDAY"), RunStatus.SOLVED);
    given().get(ignoredWishes(id)).then().statusCode(200).body("size()", equalTo(0));
  }

  @Test
  @Order(19)
  void ignored_wishes_need_a_login_also_when_published() {
    UUID id = weekRun(wish("T1", "UNWANTED", "MONDAY"), RunStatus.SOLVED);
    service.publish(id, "maria");
    given().get(SCHEDULES + "/" + id).then().statusCode(200);
    given().get(ignoredWishes(id)).then().statusCode(401);
  }

  @Test
  @Order(20)
  @TestSecurity(user = "student", roles = "student")
  void ignored_wishes_are_forbidden_to_other_roles_also_when_published() {
    UUID id = weekRun(wish("T1", "UNWANTED", "MONDAY"), RunStatus.SOLVED);
    service.publish(id, "maria");
    given().get(SCHEDULES + "/" + id).then().statusCode(200);
    given().get(ignoredWishes(id)).then().statusCode(403);
  }

  @Test
  @Order(21)
  @TestSecurity(user = "maria", roles = "staff")
  void only_a_solved_schedule_has_ignored_wishes() {
    given().get(ignoredWishes(UUID.randomUUID())).then().statusCode(404);
    String wish = wish("T1", "UNWANTED", "MONDAY");
    UUID solving = weekRun(wish, RunStatus.SOLVING);
    try {
      given()
          .get(ignoredWishes(solving))
          .then()
          .statusCode(409)
          .body("detail", containsString("още се изчислява"));
    } finally {
      store.finish(solving, RunStatus.FAILED, OffsetDateTime.now(), null, null, "x", 5);
    }
    given()
        .get(ignoredWishes(weekRun(wish, RunStatus.FAILED)))
        .then()
        .statusCode(409)
        .body("detail", containsString("е неуспешно"));
  }

  /** The synthetic session with one wish, and {@code [null]} as the list at {@code field}. */
  private static String gap(String field) {
    ObjectNode document = readTree(synthetic());
    document.putArray("teacherPreferences").addObject().put("teacher", "Т").put("kind", "UNWANTED");
    int dot = field.lastIndexOf('.');
    String owner = dot < 0 ? "" : "/" + field.substring(0, dot).replace("[0]", "/0");
    ((ObjectNode) document.at(owner)).putArray(field.substring(dot + 1)).addNull();
    return document.toString();
  }

  private static ObjectNode readTree(String json) {
    try {
      return (ObjectNode) Fixtures.mapper().readTree(json);
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "exams",
        "exams[0].examiners",
        "exams[0].groups",
        "exams[0].rooms",
        "teacherPreferences",
        "teacherPreferences[0].dates",
        "teacherPreferences[0].weekdays",
        "nonExamDays",
        "session.weekdays",
        "session.startTimes"
      })
  @Order(17)
  @TestSecurity(user = "maria", roles = "staff")
  void a_list_with_a_gap_is_400_names_the_field_and_nothing_is_stored(String field) {
    refused(gap(field), "Грешно поле " + field, "null");
  }

  @Test
  @Order(18)
  @TestSecurity(user = "maria", roles = "staff")
  void the_character_0_is_400_names_the_field_and_nothing_is_stored() {
    refused(changed(FIRST_ID, "\"id\": \"sit2\\u0000math\","), "Грешно поле exams[0].id", "U+0000");
  }

  @ParameterizedTest
  @ValueSource(strings = {"a\0b", "\0", "\0a", "a\0"})
  @Order(23)
  @TestSecurity(user = "maria", roles = "staff")
  void a_name_with_the_character_0_is_400_and_nothing_is_stored(String name) {
    Object before = json(SESSIONS);
    given()
        .contentType(ContentType.JSON)
        .queryParam("name", name)
        .body(synthetic())
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("violations.field", hasItem(endsWith(".name")));
    assertThat(json(SESSIONS)).isEqualTo(before);
  }

  static Stream<String> acceptedNames() {
    return Stream.of("Зимна сесия 2027", "я".repeat(200));
  }

  @ParameterizedTest
  @MethodSource("acceptedNames")
  @Order(24)
  @TestSecurity(user = "maria", roles = "staff")
  void a_cyrillic_name_and_one_of_200_characters_are_kept_unchanged(String name) {
    String id =
        given()
            .contentType(ContentType.JSON)
            .queryParam("name", name)
            .body(synthetic())
            .post(SESSIONS)
            .then()
            .statusCode(201)
            .body("name", equalTo(name))
            .extract()
            .path("id");
    given()
        .get(SESSIONS)
        .then()
        .statusCode(200)
        .body("find { it.id == '" + id + "' }.name", equalTo(name));
  }

  @ParameterizedTest
  @NullSource
  @ValueSource(strings = "   ")
  @Order(25)
  @TestSecurity(user = "maria", roles = "staff")
  void a_missing_name_and_one_of_spaces_become_the_default_name(@Nullable String name) {
    var request = given().contentType(ContentType.JSON).body(synthetic());
    if (name != null) {
      request.queryParam("name", name);
    }
    request
        .post(SESSIONS)
        .then()
        .statusCode(201)
        .body("name", equalTo("Редовна сесия, редовно обучение, 25.01.2027 г.–12.02.2027 г."));
  }

  /** Two drafts of one session, published at the same moment (#537). */
  @Test
  @Order(22)
  @TestSecurity(user = "maria", roles = "staff")
  void two_simultaneous_publishes_leave_one_published_schedule() throws Exception {
    for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
      UUID sessionId = UUID.randomUUID();
      store.saveSession(
          new ExamStore.StoredSession(sessionId, "Две", OffsetDateTime.now(), 11, synthetic()));
      UUID one = draft(sessionId);
      UUID other = draft(sessionId);

      SimultaneousSaves.bothAnswer200(
          () -> given().post(SCHEDULES + "/" + one + "/publish"),
          () -> given().post(SCHEDULES + "/" + other + "/publish"));

      List<PublicationState> states =
          Stream.of(one, other).map(id -> store.find(id).orElseThrow().publication()).toList();
      assertThat(states)
          .extracting(PublicationState::state)
          .as("pair %d", i)
          .containsExactlyInAnyOrder(Publication.PUBLISHED, Publication.CANCELLED);
      assertThat(states)
          .filteredOn(state -> state.state() == Publication.CANCELLED)
          .singleElement()
          .satisfies(cancelled -> {
            assertThat(cancelled.cancelledBy()).isEqualTo("maria");
            assertThat(cancelled.cancelledAt()).isNotNull();
          });
    }
  }

  /** A solved run without placements, stored without solving. */
  private UUID draft(UUID sessionId) {
    UUID id = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    store.create(ExamRun.started(id, sessionId, at, 1, 11));
    store.finish(id, RunStatus.SOLVED, at, "0hard/0soft", "[]", null, 11);
    return id;
  }
}
