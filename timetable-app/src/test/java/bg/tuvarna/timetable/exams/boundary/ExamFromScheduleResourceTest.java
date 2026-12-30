package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.control.ChangedRooms;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Starting an exam run from a solved schedule of the same session through the API (F2, #951). */
@QuarkusTest
@Tag("component")
@TestSecurity(user = "maria", roles = "staff")
class ExamFromScheduleResourceTest {

  private static final String SCHEDULES = "/api/exam-schedules/";
  private static final LocalDate TUESDAY = LocalDate.of(2027, 3, 9);
  private static final LocalDate THURSDAY = LocalDate.of(2027, 3, 11);

  @Inject ExamStore store;
  @Inject CalendarStore calendar;
  @Inject RoomCatalog catalog;
  @Inject AgroalDataSource dataSource;

  /** Five exams of one group in two weeks; each one may have an agreed place. */
  private static UUID session(Map<Integer, String> fixed) {
    return session(fixed, "");
  }

  private static UUID session(Map<Integer, String> fixed, String preferences) {
    String exams =
        IntStream.rangeClosed(1, 5)
            .mapToObj(i ->
                """
                {"id": "e%d", "discipline": "Дисциплина %d", "examiners": ["T%d"], "students": 30,
                 "groups": [{"specialty": "СИТ", "course": 2, "group": "1"}]%s}
                """
                    .formatted(i, i, i, fixed.containsKey(i) ? ", \"fixed\": " + fixed.get(i) : ""))
            .collect(Collectors.joining(","));
    String document =
        """
        {"synthetic": true, "session": {"kind": "REGULAR", "studyForm": "FULL_TIME",
         "firstDay": "2027-03-08", "lastDay": "2027-03-19", "minDaysBetween": 1}, "exams": [%s]%s}
        """
            .formatted(exams, preferences);
    return UUID.fromString(
        given()
            .contentType(ContentType.JSON)
            .body(document)
            .post("/api/exam-sessions")
            .then()
            .statusCode(201)
            .extract()
            .path("id"));
  }

  private static Response start(UUID session, @Nullable UUID source, int seconds) {
    Map<String, Object> body = new HashMap<>();
    body.put("sessionId", session);
    body.put("timeLimitSeconds", seconds);
    if (source != null) {
      body.put("fromExamScheduleId", source);
    }
    return given().contentType(ContentType.JSON).body(body).post("/api/exam-schedules");
  }

  private static UUID started(UUID session, @Nullable UUID source, int seconds) {
    Map<String, Object> answer =
        start(session, source, seconds).then().statusCode(202).extract().path("$");
    if (source == null) {
      assertThat(answer).doesNotContainKeys("sourceExamScheduleId", "moved");
    } else {
      assertThat(answer)
          .containsEntry("sourceExamScheduleId", source.toString())
          .doesNotContainKey("moved");
    }
    return UUID.fromString((String) answer.get("id"));
  }

  private static UUID solved(UUID session, @Nullable UUID source) throws InterruptedException {
    return ended(started(session, source, 1));
  }

  private static UUID ended(UUID id) throws InterruptedException {
    for (int i = 0; i < 150 && "SOLVING".equals(status(id).get("status")); i++) {
      Thread.sleep(200);
    }
    assertThat(status(id)).containsEntry("status", "SOLVED");
    return id;
  }

  private static Map<String, Object> status(UUID id) {
    return given().get(SCHEDULES + id).then().statusCode(200).extract().path("$");
  }

  /** The date, start and room of every exam. */
  private static Map<String, List<Object>> places(UUID id) {
    List<Map<String, Object>> exams =
        given().get(SCHEDULES + id + "/exams").then().statusCode(200).extract().path("$");
    return exams.stream()
        .collect(
            Collectors.toMap(
                exam -> (String) exam.get("id"),
                exam ->
                    Stream.of("date", "start", "room")
                        .map(field -> Objects.requireNonNull(exam.get(field)))
                        .toList()));
  }

  private static int differing(Map<String, List<Object>> before, Map<String, List<Object>> after) {
    assertThat(after).containsOnlyKeys(before.keySet());
    return (int)
        before.entrySet().stream()
            .filter(exam -> !exam.getValue().equals(after.get(exam.getKey())))
            .count();
  }

  private static void assertRefused(Response answer, int status, String... named) {
    String detail = answer.then().statusCode(status).extract().path("detail");
    assertThat(detail).contains(named);
  }

  private static HardSoftScore oneLevel(String score) {
    return HardSoftScore.parseScore(score.endsWith("hard") ? score + "/0soft" : "0hard/" + score);
  }

  @Test
  void a_fresh_run_ends_without_a_source_and_without_moved_exams() throws Exception {
    UUID id = solved(session(Map.of()), null);

    assertThat(status(id)).doesNotContainKeys("sourceExamScheduleId", "moved");
  }

  @Test
  void a_closed_day_is_left_and_only_the_moved_exams_are_counted() throws Exception {
    UUID session = session(Map.of());
    UUID source = solved(session, null);
    given().post(SCHEDULES + source + "/publish").then().statusCode(200);
    Map<String, Object> published = status(source);
    Map<String, List<Object>> before = places(source);
    String closed = (String) before.get("e1").getFirst();
    List<NonTeachingDay> seeded = calendar.calendar().days();
    try {
      calendar.replace(List.of(NonTeachingDay.of("Ректорски ден", LocalDate.parse(closed), null)));

      UUID id = solved(session, source);

      Map<String, List<Object>> after = places(id);
      assertThat(after.values()).noneMatch(place -> place.getFirst().equals(closed));
      assertThat(status(id))
          .containsEntry("hardScore", 0)
          .containsEntry("unassigned", 0)
          .containsEntry("sourceExamScheduleId", source.toString())
          .containsEntry("moved", differing(before, after));
      assertThat((Integer) status(id).get("moved")).isPositive();
      assertThat(status(source)).isEqualTo(published);
      assertThat(places(source)).isEqualTo(before);
      assertScoreIsExplained(id);
    } finally {
      calendar.replace(seeded);
    }
  }

  @Test
  void a_met_preferred_time_is_a_reward_in_the_explanation_of_a_run_from_a_source()
      throws Exception {
    String days = "\"MONDAY\", \"TUESDAY\", \"WEDNESDAY\", \"THURSDAY\", \"FRIDAY\"";
    UUID session =
        session(
            Map.of(),
            """
            , "teacherPreferences": [{"teacher": "T1", "kind": "PREFERRED", "weekdays": [%s]}]
            """
                .formatted(days));

    UUID id = solved(session, solved(session, null));

    List<Map<String, Object>> entries =
        given().get(SCHEDULES + id + "/violations").then().statusCode(200).extract().path("$");
    assertThat(entries.getLast())
        .containsEntry("rule", "E12")
        .containsEntry("reward", true)
        .containsEntry("hard", false)
        .containsEntry("matches", 1)
        .containsEntry("score", "5soft");
    assertScoreIsExplained(id);
  }

  /**
   * The score is the sum of the entries of the explanation, and a preview starts from the same
   * score.
   */
  private static void assertScoreIsExplained(UUID id) {
    String score = (String) status(id).get("score");
    List<String> parts =
        given().get(SCHEDULES + id + "/violations").then().statusCode(200).extract().path("score");
    HardSoftScore sum =
        parts.stream()
            .map(ExamFromScheduleResourceTest::oneLevel)
            .reduce(HardSoftScore.ZERO, HardSoftScore::add);
    assertThat(sum).isEqualTo(HardSoftScore.parseScore(score));
    String before = moved(id, true).then().statusCode(200).extract().path("scoreBefore");
    assertThat(before).isEqualTo(score);
  }

  /** Moves exam e2 to another hour of its day. */
  private static Response moved(UUID id, boolean preview) {
    List<Object> place = Objects.requireNonNull(places(id).get("e2"));
    return given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "examId",
                "e2",
                "date",
                place.get(0),
                "start",
                place.get(1).equals("13:00") ? "09:00" : "13:00",
                "version",
                0,
                "preview",
                preview))
        .post(SCHEDULES + id + "/moves");
  }

  @Test
  void a_room_closed_after_the_source_holds_no_exam_of_the_new_run() throws Exception {
    UUID session = session(Map.of());
    UUID source = solved(session, null);
    Map<String, List<Object>> before = places(source);
    String closed = (String) before.get("e1").getLast();
    List<CatalogRoom> seeded = catalog.catalogRooms();
    try {
      close(closed);

      UUID id = solved(session, source);

      Map<String, List<Object>> after = places(id);
      assertThat(after.values()).noneMatch(place -> place.getLast().equals(closed));
      assertThat(status(id)).containsEntry("moved", differing(before, after));
      assertThat(places(source)).isEqualTo(before);
    } finally {
      ChangedRooms.restore(catalog, dataSource, seeded);
    }
  }

  private void close(String id) {
    Room room =
        catalog.rooms().stream().filter(one -> one.id().equals(id)).findFirst().orElseThrow();
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "type", room.type().name(),
                "capacity", room.capacity(),
                "hasProjector", room.hasProjector(),
                "hasPc", room.hasPc(),
                "closed", true))
        .put("/api/rooms/{roomId}", id)
        .then()
        .statusCode(200);
  }

  @Test
  void a_move_by_hand_in_the_source_does_not_change_what_a_stopped_run_counts_against()
      throws Exception {
    UUID session = session(Map.of());
    UUID source = solved(session, null);
    Map<String, List<Object>> before = places(source);
    UUID id = started(session, source, 60);

    moved(source, false).then().statusCode(200);
    assertThat(differing(before, places(source))).isEqualTo(1);
    assertThat(status(id)).containsEntry("status", "SOLVING");
    given().post(SCHEDULES + id + "/stop").then().statusCode(200);

    ended(id);
    assertThat(status(id)).containsEntry("moved", differing(before, places(id)));
  }

  private UUID stored(UUID session, RunStatus status) {
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
    ExamRun run = ExamRun.started(UUID.randomUUID(), session, now, 60, 5);
    store.create(run);
    if (status != RunStatus.SOLVING) {
      store.finish(run.id(), status, now, null, status == RunStatus.SOLVED ? "[]" : null, null, 5);
    }
    return run.id();
  }

  @Test
  void a_wrong_source_is_refused_with_the_reason_and_nothing_is_stored() {
    UUID session = session(Map.of());
    UUID foreign = stored(session(Map.of()), RunStatus.SOLVED);
    UUID solving = stored(session, RunStatus.SOLVING);
    UUID failed = stored(session, RunStatus.FAILED);
    UUID unknown = UUID.randomUUID();
    int before = store.list().size();

    assertRefused(start(session, unknown, 1), 404, "Няма изпитен график " + unknown);
    assertRefused(start(unknown, foreign, 1), 404, "Няма изпитна сесия " + unknown);
    assertRefused(start(session, foreign, 1), 400, "е от друга сесия");
    assertRefused(start(session, solving, 1), 409, "още се изчислява");
    assertRefused(start(session, failed, 1), 409, "неуспешно");

    assertThat(store.list()).hasSize(before);
    // Nobody solves it, so it must not stay behind as a run in progress.
    store.finish(
        solving, RunStatus.FAILED, OffsetDateTime.now(ZoneOffset.UTC), null, null, null, 5);
  }

  @Test
  @TestSecurity
  void without_a_login_it_is_401() {
    start(UUID.randomUUID(), UUID.randomUUID(), 1).then().statusCode(401);
  }

  @Test
  @TestSecurity(user = "student", roles = "student")
  void with_another_role_it_is_403() {
    start(UUID.randomUUID(), UUID.randomUUID(), 1).then().statusCode(403);
  }

  @Test
  void agreed_dates_on_closed_days_are_all_named_and_the_published_schedule_still_opens()
      throws Exception {
    UUID session =
        session(
            Map.of(
                2, "{\"date\": \"2027-03-09\", \"start\": \"09:00\", \"room\": \"517 Е\"}",
                4, "{\"date\": \"2027-03-11\", \"start\": \"11:00\"}"));
    UUID source = solved(session, null);
    given().post(SCHEDULES + source + "/publish").then().statusCode(200);
    Map<String, Object> published = status(source);
    Map<String, List<Object>> before = places(source);
    int runs = store.list().size();
    List<NonTeachingDay> seeded = calendar.calendar().days();
    try {
      calendar.replace(
          List.of(
              NonTeachingDay.of("Ректорски ден", TUESDAY, null),
              NonTeachingDay.of("Празник", THURSDAY, null)));

      for (UUID from : new UUID[] {source, null}) {
        assertRefused(
            start(session, from, 1),
            400,
            "Изпит e2: уговорената дата 09.03.2027 г. не е изпитен ден",
            "Изпит e4: уговорената дата 11.03.2027 г. не е изпитен ден",
            "Поправете уговорените дати");
      }

      assertThat(store.list()).hasSize(runs);
      assertThat(status(source)).isEqualTo(published);
      assertThat(places(source)).isEqualTo(before);
    } finally {
      calendar.replace(seeded);
    }
  }
}
