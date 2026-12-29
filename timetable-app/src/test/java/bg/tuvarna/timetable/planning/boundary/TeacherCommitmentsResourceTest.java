package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timetable;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.UserTransaction;
import java.time.DayOfWeek;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Staff read the commitments of a teacher and decide „Не е заетост“ (F6, R11). */
@QuarkusTest
@Tag("component")
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class TeacherCommitmentsResourceTest {

  private static final String PATH = "/api/teacher-commitments";
  private static final String TEACHER = "ДОЦ ИЗМИСЛЕН ПРЕПОДАВАТЕЛ";
  private static final String OTHER = "ДРУГА ЗАЕТОСТ (КОМИСИИ)";
  private static final String COUNCIL = "КАТЕДРЕН СЪВЕТ";
  private static final String MARKER = "ТАЙНА-БЕЛЕЖКА-899";

  @Inject DatasetStore datasets;
  @Inject TimetableService timetables;
  @Inject EntityManager em;
  @Inject UserTransaction transaction;

  @AfterEach
  void removeDecisions() throws Exception {
    transaction.begin();
    em.createNativeQuery("delete from lifted_commitment").executeUpdate();
    em.createNativeQuery("delete from teacher_availability where teacher_name = ?1")
        .setParameter(1, TEACHER)
        .executeUpdate();
    transaction.commit();
  }

  @Test
  void the_sample_has_49_liftable_commitments_of_14_teachers_with_notes() {
    given()
        .contentType(ContentType.JSON)
        .body(Fixtures.sampleJson())
        .post("/api/datasets")
        .then()
        .statusCode(201);

    List<Map<String, Object>> teachers =
        given().get(PATH).then().statusCode(200).extract().path("");

    List<Map<String, Object>> all = new ArrayList<>();
    teachers.forEach(teacher -> all.addAll(entries(teacher)));
    List<Map<String, Object>> liftable =
        all.stream().filter(c -> Boolean.TRUE.equals(c.get("liftable"))).toList();
    assertThat(liftable)
        .hasSize(49)
        .allSatisfy(c -> assertThat((List<?>) c.get("notes")).isNotEmpty())
        .allSatisfy(c -> assertThat(c.get("lifted")).isEqualTo(false));
    assertThat(
            teachers.stream()
                .filter(t -> entries(t).stream().anyMatch(c -> c.get("liftable").equals(true))))
        .hasSize(14);
    assertThat(all.stream().filter(c -> c.get("kind").toString().contains("СЪВЕТ")))
        .isNotEmpty()
        .allSatisfy(c -> assertThat(c.get("liftable")).isEqualTo(false));
    assertThat(teachers).extracting(t -> t.get("teacher").toString()).isSorted();
  }

  @Test
  void a_stored_document_shows_its_notes_and_a_decision_lasts_over_the_next_import() {
    stored(entry(OTHER, "09:00 - 11:00", "Първа бележка"), entry(COUNCIL, "09:00 - 11:00", ""));

    assertThat(shown())
        .containsExactly(
            Map.of(
                "day",
                "MONDAY",
                "from",
                "09:00",
                "to",
                "11:00",
                "kind",
                OTHER,
                "notes",
                List.of("Първа бележка"),
                "liftable",
                true,
                "lifted",
                false),
            Map.of(
                "day",
                "MONDAY",
                "from",
                "09:00",
                "to",
                "11:00",
                "kind",
                COUNCIL,
                "notes",
                List.of(),
                "liftable",
                false,
                "lifted",
                false));

    for (int i = 0; i < 2; i++) {
      put(decision("09:00", "11:00", true))
          .then()
          .statusCode(200)
          .body("kind", equalTo(OTHER))
          .body("notes[0]", equalTo("Първа бележка"))
          .body("lifted", equalTo(true));
      assertThat(decisions()).isEqualTo(1);
    }

    stored(entry(OTHER, "09:00 - 11:00", "Друга бележка"));
    assertThat(shown())
        .singleElement()
        .satisfies(c -> assertThat(c).containsEntry("lifted", true))
        .satisfies(c -> assertThat(c).containsEntry("notes", List.of("Друга бележка")));

    UUID other = stored(entry(OTHER, "09:00 - 12:00", "Друга бележка"));
    assertThat(shown())
        .singleElement()
        .satisfies(c -> assertThat(c).containsEntry("lifted", false));
    assertThat(blockedInANewRun(other)).isTrue();
  }

  @Test
  void a_lifted_entry_does_not_block_a_new_run_until_it_is_taken_back() {
    UUID dataset = stored(entry(OTHER, "09:00 - 11:00", "Бележка"));
    assertThat(blockedInANewRun(dataset)).isTrue();

    put(decision("09:00", "11:00", true)).then().statusCode(200);
    assertThat(blockedInANewRun(dataset)).isFalse();

    for (int i = 0; i < 2; i++) {
      put(decision("09:00", "11:00", false)).then().statusCode(200).body("lifted", equalTo(false));
      assertThat(decisions()).isZero();
    }
    assertThat(blockedInANewRun(dataset)).isTrue();
  }

  @Test
  void what_cannot_be_decided_is_refused_in_bulgarian_and_stores_nothing() {
    stored(entry(OTHER, "09:00 - 11:00", "Бележка"), entry(COUNCIL, "13:00 - 15:00", ""));

    refused(decision("09:00", "12:00", true), "няма такава седмична заетост");
    Map<String, Object> stranger = decision("09:00", "11:00", true);
    stranger.put("teacher", "Няма Такъв");
    refused(stranger, "няма такава седмична заетост");
    refused(decision("13:00", "15:00", true), "винаги блокира");
    for (String field : List.of("teacher", "day", "from", "to", "lifted")) {
      Map<String, Object> gap = decision("09:00", "11:00", true);
      gap.remove(field);
      refused(gap, "Грешно поле " + field + ": липсва задължително поле.");
      gap.put(field, null);
      refused(gap, "Грешно поле " + field + ": липсва задължително поле.");
    }
    for (String time : List.of("9:00", "25:00", "", "сутрин")) {
      refused(decision(time, "11:00", true), "Грешно поле from: стойността не е в очаквания вид");
      refused(decision("09:00", time, true), "Грешно поле to: стойността не е в очаквания вид");
    }
    assertThat(decisions()).isZero();
  }

  @Test
  void two_equal_saves_at_once_both_answer_200() throws Exception {
    stored(entry(OTHER, "09:00 - 11:00", "Бележка"));

    for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
      SimultaneousSaves.bothAnswer200(
          () -> put(decision("09:00", "11:00", true)), () -> put(decision("09:00", "11:00", true)));
      assertThat(decisions()).isEqualTo(1);
      SimultaneousSaves.bothAnswer200(
          () -> put(decision("09:00", "11:00", false)),
          () -> put(decision("09:00", "11:00", false)));
      assertThat(decisions()).isZero();
    }
  }

  @Test
  void a_note_is_in_no_answer_of_the_timetable_and_in_no_log_line() throws InterruptedException {
    List<String> lines = new CopyOnWriteArrayList<>();
    Handler handler = collector(lines);
    Logger root = Logger.getLogger("");
    root.addHandler(handler);
    try {
      // Every hour of the week is taken, so the class breaks R11.
      List<Map<String, Object>> week = new ArrayList<>();
      for (DayOfWeek day : DayOfWeek.values()) {
        Map<String, Object> entry = entry(OTHER, "07:00 - 21:00", MARKER);
        entry.put("dayOfTheWeek", day.name());
        week.add(entry);
      }
      String dataset =
          given()
              .contentType(ContentType.JSON)
              .body(document(week))
              .post("/api/datasets")
              .then()
              .statusCode(201)
              .extract()
              .path("id");
      assertThat(given().get(PATH).asString()).contains(MARKER);
      String run = solve(UUID.fromString(dataset));

      String violations = answer("/api/timetables/" + run + "/violations");
      assertThat(violations).contains("\"rule\":\"R11\"", TEACHER);
      assertThat(violations).doesNotContain(MARKER);
      assertThat(answer("/api/timetables/" + run + "/sheets")).doesNotContain(MARKER);
      assertThat(answer("/api/timetables/" + run + "/export")).doesNotContain(MARKER);
    } finally {
      root.removeHandler(handler);
    }
    assertThat(lines).anyMatch(line -> line.contains("Import started"));
    assertThat(lines).noneMatch(line -> line.contains(MARKER));
  }

  // ---------------------------------------------------------------- helpers

  private static Handler collector(List<String> lines) {
    return new Handler() {
      @Override
      public void publish(LogRecord line) {
        lines.add(line.getMessage() + " " + java.util.Arrays.toString(line.getParameters()));
      }

      @Override
      public void flush() {
        // nothing is buffered
      }

      @Override
      public void close() {
        // nothing is open
      }
    };
  }

  private static String answer(String path) {
    return given().get(path).then().statusCode(200).extract().asString();
  }

  /** Solves the dataset for a second and returns the id of the run. */
  private static String solve(UUID dataset) throws InterruptedException {
    String run =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", dataset.toString(), "timeLimitSeconds", 1))
            .post("/api/timetables")
            .then()
            .extract()
            .path("id");
    for (int i = 0; i < 300; i++) {
      if ("SOLVED".equals(given().get("/api/timetables/" + run).path("status"))) {
        return run;
      }
      Thread.sleep(100);
    }
    throw new AssertionError("run " + run + " did not end");
  }

  /** Whether the teacher is blocked on Monday at 9:15 in the problem of a run started now. */
  private boolean blockedInANewRun(UUID dataset) {
    UUID run = timetables.start(dataset, 1).orElseThrow().id();
    try {
      Timetable problem = timetables.solution(run).orElseThrow();
      Teacher teacher = problem.getLessons().getFirst().getTeacher();
      assertThat(teacher.name()).isEqualTo(TEACHER);
      return teacher.isBlocked(DayOfWeek.MONDAY, 3, 1);
    } finally {
      timetables.stop(run);
    }
  }

  private static Map<String, Object> entry(String kind, String duration, String note) {
    Map<String, Object> entry = new HashMap<>();
    entry.put("syvet", kind);
    entry.put("dayOfTheWeek", "MONDAY");
    entry.put("duration", duration);
    entry.put("zabelejka", note);
    entry.put("dates", List.of());
    return entry;
  }

  /** One teacher with one weekly class and these commitments. */
  private static Map<String, Object> document(List<Map<String, Object>> commitments) {
    Map<String, Object> row =
        Map.of(
            "discipline",
            Map.of("name", "Измислена дисциплина"),
            "specialnost",
            Map.of("name", "СИТ"),
            "activity",
            Map.of("name", "LECII"),
            "group",
            "1а",
            "weeks",
            "1-15",
            "unionNumber",
            0);
    Map<String, Object> card =
        Map.of(
            "id",
            "pk-" + UUID.randomUUID(),
            "semesterType",
            "ZIMEN",
            "rows",
            List.of(row),
            "additionalMemberships",
            commitments);
    return Map.of(
        "teachers",
        List.of(
            Map.of(
                "teacherId",
                "t-899",
                "teacherName",
                TEACHER,
                "years",
                List.of(Map.of("year", 2026, "perfokartas", List.of(card))))));
  }

  /** Writes a document straight to the store, as a version before this table did. */
  @SafeVarargs
  private UUID stored(Map<String, Object>... commitments) {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "заетости",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(1, 1, 1, 1, 0, 1, 0, commitments.length),
            List.of());
    try {
      datasets.save(info, Fixtures.mapper().writeValueAsString(document(List.of(commitments))));
    } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
    return info.id();
  }

  @SuppressWarnings("unchecked")
  private static List<Map<String, Object>> entries(Map<String, Object> teacher) {
    return (List<Map<String, Object>>) teacher.get("commitments");
  }

  private static List<Map<String, Object>> shown() {
    return given()
        .get(PATH)
        .then()
        .statusCode(200)
        .extract()
        .path("find { it.teacher == '" + TEACHER + "' }.commitments");
  }

  private long decisions() {
    return ((Number)
            em.createNativeQuery("select count(*) from lifted_commitment").getSingleResult())
        .longValue();
  }

  private static Map<String, Object> decision(String from, String to, boolean lifted) {
    Map<String, Object> body = new HashMap<>();
    body.put("teacher", TEACHER);
    body.put("day", "MONDAY");
    body.put("from", from);
    body.put("to", to);
    body.put("lifted", lifted);
    return body;
  }

  private static void refused(Map<String, Object> body, String reason) {
    put(body).then().statusCode(400).body("detail", containsString(reason));
  }

  private static Response put(Map<String, Object> body) {
    return given().contentType(ContentType.JSON).body(body).put(PATH);
  }
}
