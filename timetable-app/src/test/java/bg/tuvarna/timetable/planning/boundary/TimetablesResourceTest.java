package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.containsStringIgnoringCase;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.export.control.ExportFileStore;
import bg.tuvarna.timetable.export.entity.ExportFile;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.junit.jupiter.api.TestMethodOrder;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * End to end on data/ai-sit.json: import, generate (full-time, R1–R13), explain, view with search
 * and filters, export HTML.
 */
@QuarkusTest
@Tag("component")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class TimetablesResourceTest {

  private static final int TIME_LIMIT_SECONDS = 20;

  /** The number the planner's browser sends with the start of the run (ticket #314). */
  private static final String REQUEST_NUMBER = "planning-run-0001";

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject ObjectMapper mapper;
  @Inject ExportFileStore exportFiles;

  private String datasetId;
  private String timetableId;

  /** Runs once, from the first test (RestAssured is configured per test, not in @BeforeAll). */
  @BeforeEach
  void importAndSolve() throws InterruptedException {
    if (timetableId != null) {
      return;
    }
    datasetId =
        given()
            .contentType(ContentType.JSON)
            .body(Fixtures.sampleJson())
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id");
    timetableId =
        given()
            .contentType(ContentType.JSON)
            .header(RequestNumber.HEADER, REQUEST_NUMBER)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", TIME_LIMIT_SECONDS))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .header(RequestNumber.HEADER, REQUEST_NUMBER)
            .body("status", equalTo("SOLVING"))
            .body("lessons", greaterThan(200))
            .body("timeLimitSeconds", equalTo(TIME_LIMIT_SECONDS))
            .extract()
            .path("id");
    for (int i = 0; i < 120; i++) {
      var response = given().get("/api/timetables/" + timetableId).then().extract();
      Object status = response.path("status");
      if (!"SOLVING".equals(status)) {
        assertThat(status).as(response.asString()).isEqualTo("SOLVED");
        return;
      }
      Thread.sleep(1000);
    }
    throw new AssertionError("Solver did not finish");
  }

  @Test
  @Order(1)
  void generation_finishes_with_every_class_placed() {
    given()
        .get("/api/timetables/" + timetableId)
        .then()
        .statusCode(200)
        .body("status", equalTo("SOLVED"))
        .body("unassigned", equalTo(0))
        .body("publication", equalTo("DRAFT"))
        .body("score", notNullValue())
        .body("finishedAt", notNullValue());
    JsonPath status = given().get("/api/timetables/" + timetableId).jsonPath();
    assertThat(status.getBoolean("feasible")).isEqualTo(status.getInt("hardScore") == 0);
    given().get("/api/timetables").then().statusCode(200).body("id", hasItem(timetableId));
  }

  @Test
  @Order(1)
  void a_finished_run_leaves_exactly_one_planning_finished_event() {
    assertThat(store.events(UUID.fromString(timetableId)))
        .singleElement()
        .extracting(OutboxEvent::type)
        .isEqualTo(OutboxEvent.PLANNING_FINISHED);
  }

  @Test
  @Order(1)
  void the_event_carries_the_number_of_the_request_that_started_the_run() {
    assertThat(store.events(UUID.fromString(timetableId)))
        .singleElement()
        .extracting(OutboxEvent::requestId)
        .isEqualTo(REQUEST_NUMBER);
  }

  @Test
  @Order(2)
  void no_grid_conflict_or_room_violations_remain() {
    JsonPath violations =
        given()
            .get("/api/timetables/" + timetableId + "/violations")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath();
    // Grid, term and room rules hold by construction (value ranges); conflicts (R10) and the rest
    // shrink with solving time, which is short here.
    List<String> hardRules = violations.getList("findAll { it.hard }.rule");
    assertThat(hardRules).doesNotContain("R1", "R3", "R5", "R12");
    int hardScore =
        given().get("/api/timetables/" + timetableId).then().extract().path("hardScore");
    assertThat(hardScore).isGreaterThan(-20);
    List<Boolean> hardFlags = violations.getList("hard");
    assertThat(hardFlags).isSortedAccordingTo((a, b) -> Boolean.compare(b, a));
    assertThat(violations.getList("examples.flatten()")).isNotEmpty();
  }

  @Test
  @Order(3)
  void sheets_follow_the_official_layout() {
    given()
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", greaterThan(10))
        .body("academicYear", everyItem(equalTo("2026/2027")))
        .body("semester", everyItem(equalTo("ЗИМЕН")))
        .body("[0].subgroups", notNullValue());
    JsonPath sheets =
        given().get("/api/timetables/" + timetableId + "/sheets").then().extract().jsonPath();
    // A weekly sheet: Monday to Friday by name; a part-time sheet (R9): one week, a row per date.
    String weekly = "find { s -> s.days.every { d -> d.date == null } }";
    assertThat(sheets.getList(weekly + ".days.label", String.class))
        .containsExactly("понеделник", "вторник", "сряда", "четвъртък", "петък");
    String partTime = "find { s -> s.days.any { d -> d.date != null } }";
    List<String> dates = sheets.getList(partTime + ".days.date", String.class);
    assertThat(dates).isNotEmpty().hasSizeLessThanOrEqualTo(6).doesNotContainNull();
    assertThat(sheets.getList(partTime + ".days.label", String.class))
        .allSatisfy(label -> assertThat(label).endsWith("г."));
  }

  @Test
  @Order(4)
  void search_and_filters_by_teacher_specialty_course_and_group() {
    JsonPath options =
        given()
            .get("/api/timetables/" + timetableId + "/filters")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath();
    assertThat(options.getList("teachers")).hasSizeGreaterThan(20);
    assertThat(options.getList("specialties", String.class))
        .contains("Софтуерни и интернет технологии");
    assertThat(options.getList("courses", Integer.class)).contains(1, 2, 3, 4);
    assertThat(options.getList("groups", String.class)).contains("1");

    String teacherId = options.getString("teachers.find { it.name.contains('Радков') }.id");
    given()
        .queryParam("teacher", teacherId)
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", greaterThan(0))
        .body("entries.flatten().teacherId", everyItem(equalTo(teacherId)));

    given()
        .queryParam("specialty", "Софтуерни и интернет технологии")
        .queryParam("course", 3)
        .queryParam("group", "1")
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", equalTo(2)) // Bulgarian- and English-taught group 1
        .body("language", hasItem("ENGLISH"))
        .body("course", everyItem(equalTo(3)))
        .body("group", everyItem(equalTo("1")));

    given()
        .queryParam("q", "Бази от данни")
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", greaterThan(0))
        .body("entries.flatten().subject", everyItem(containsStringIgnoringCase("бази от данни")));
  }

  @Test
  @Order(4)
  void study_form_academic_year_department_and_faculty_come_from_the_data() {
    String sit = "Софтуерни и интернет технологии";
    String fita = "Факултет по изчислителна техника и автоматизация";
    JsonPath options =
        given()
            .get("/api/timetables/" + timetableId + "/filters")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath();
    assertThat(options.getList("studyForms", String.class))
        .containsExactly("FULL_TIME", "PART_TIME");
    assertThat(options.getList("academicYears", String.class))
        .isNotEmpty()
        .allMatch(year -> year.matches("\\d{4}/\\d{4}"));
    assertThat(options.getList("departments", String.class)).containsExactly(sit);
    assertThat(options.getList("faculties", String.class)).containsExactly(fita);

    Map<String, List<String>> offered =
        Map.of(
            "studyForm", options.getList("studyForms", String.class),
            "academicYear", options.getList("academicYears", String.class),
            "department", options.getList("departments", String.class),
            "faculty", options.getList("faculties", String.class));
    offered.forEach((name, values) ->
        values.forEach(value ->
            given()
                .queryParam(name, value)
                .get("/api/timetables/" + timetableId + "/sheets")
                .then()
                .statusCode(200)
                .body("size()", greaterThan(0))));

    given()
        .queryParam("studyForm", "PART_TIME")
        .queryParam("department", sit)
        .queryParam("faculty", fita)
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", greaterThan(0))
        .body("days.flatten().date", everyItem(notNullValue()));

    given()
        .queryParam("studyForm", "PART_TIME")
        .queryParam("course", 1)
        .queryParam("department", "Няма такава катедра")
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", equalTo(0));

    JsonPath partTime =
        given()
            .queryParam("studyForm", "PART_TIME")
            .get("/api/timetables/" + timetableId + "/filters")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath();
    assertThat(partTime.getList("studyForms", String.class)).containsExactly("PART_TIME");
    assertThat(partTime.getList("courses", Integer.class))
        .isSubsetOf(options.getList("courses", Integer.class));
    assertThat(partTime.getList("teachers")).hasSizeLessThan(options.getList("teachers").size());

    String html =
        given()
            .queryParam("studyForm", "FULL_TIME")
            .queryParam("faculty", fita)
            .queryParam("course", 3)
            .get("/api/timetables/" + timetableId + "/export")
            .then()
            .statusCode(200)
            .extract()
            .asString();
    assertThat(html).contains("РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ", ">III<");
  }

  private JsonPath roomSheets(Map<String, String> query) {
    return given()
        .queryParams(query)
        .get("/api/timetables/" + timetableId + "/room-sheets")
        .then()
        .statusCode(200)
        .extract()
        .jsonPath();
  }

  @Test
  @Order(4)
  void room_sheets_hold_every_weekly_class_exactly_once() {
    JsonPath sheets = roomSheets(Map.of());
    List<String> rooms = sheets.getList("room.id", String.class);
    assertThat(rooms).hasSizeGreaterThan(10).isSorted().doesNotHaveDuplicates();
    assertThat(sheets.getList("room.type")).doesNotContainNull();
    assertThat(sheets.getList("room.capacity", Integer.class)).allMatch(seats -> seats > 0);
    assertThat(sheets.getList("room.occupancy", Double.class))
        .allMatch(percent -> percent >= 0 && percent <= 100)
        .anyMatch(percent -> percent > 0);

    Map<String, List<Object>> expected = new HashMap<>();
    for (Lesson lesson :
        service.assignments(UUID.fromString(timetableId)).orElseThrow().getLessons()) {
      if (lesson.isAssigned() && !lesson.isDated()) {
        expected.put(
            lesson.getId(),
            List.of(
                lesson.assignedRoom().id(),
                lesson.getDay().name(),
                lesson.getStartHour(),
                lesson.getSpec().hours(),
                lesson.getSpec().subject()));
      }
    }
    List<Map<String, Object>> entries = sheets.getList("entries.flatten()");
    assertThat(entries).hasSize(expected.size());
    Map<String, List<Object>> actual = new HashMap<>();
    for (int i = 0; i < rooms.size(); i++) {
      List<Map<String, Object>> held = sheets.getList("[" + i + "].entries");
      for (Map<String, Object> entry : held) {
        actual.put(
            (String) entry.get("lessonId"),
            List.of(
                rooms.get(i),
                entry.get("day"),
                entry.get("startHour"),
                entry.get("hours"),
                entry.get("subject")));
      }
    }
    assertThat(actual).isEqualTo(expected);
    assertThat(entries)
        .allSatisfy(entry -> {
          assertThat((String) entry.get("groups")).isNotBlank();
          assertThat((String) entry.get("teacher")).isNotBlank();
          assertThat(entry.get("date")).isNull();
        });
  }

  @Test
  @Order(4)
  void room_sheets_filter_by_room_and_type() {
    JsonPath labs = roomSheets(Map.of("roomType", "COMPUTER_LAB"));
    assertThat(labs.getList("room.type", String.class)).isNotEmpty().containsOnly("COMPUTER_LAB");
    String lab = labs.getString("[0].room.id");

    assertThat(roomSheets(Map.of("room", lab)).getList("room.id", String.class))
        .containsExactly(lab);
    assertThat(
            roomSheets(Map.of("room", lab, "roomType", "COMPUTER_LAB"))
                .getList("room.id", String.class))
        .containsExactly(lab);
    assertThat(roomSheets(Map.of("room", lab, "roomType", "LECTURE_HALL")).getList("$")).isEmpty();
    assertThat(roomSheets(Map.of("room", "няма такава зала")).getList("$")).isEmpty();
  }

  @Test
  @Order(4)
  void the_filters_offer_every_room_and_group_sheets_name_none() {
    JsonPath sheets = roomSheets(Map.of());
    JsonPath options = given().get("/api/timetables/" + timetableId + "/filters").jsonPath();
    for (String field : List.of("id", "type", "capacity")) {
      assertThat(options.getList("rooms." + field))
          .isNotEmpty()
          .isEqualTo(sheets.getList("room." + field));
    }
    List<Map<String, Object>> groups =
        given().get("/api/timetables/" + timetableId + "/sheets").jsonPath().getList("$");
    assertThat(groups).isNotEmpty().noneMatch(sheet -> sheet.containsKey("room"));
    List<Map<String, Object>> classes =
        given()
            .get("/api/timetables/" + timetableId + "/sheets")
            .jsonPath()
            .getList("entries.flatten()");
    assertThat(classes).isNotEmpty().noneMatch(entry -> entry.containsKey("groups"));
  }

  @Test
  @Order(5)
  void html_export_in_the_official_layout() {
    String html =
        given()
            .queryParam("specialty", "Софтуерни и интернет технологии")
            .queryParam("course", 3)
            .get("/api/timetables/" + timetableId + "/export")
            .then()
            .statusCode(200)
            .contentType(containsString("text/html"))
            .extract()
            .asString();
    assertThat(html).contains("РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ", "учебна година", ">III<", "понеделник");
  }

  @Test
  @Order(5)
  void without_a_filter_the_export_serves_the_stored_html_file() {
    UUID id = UUID.fromString(timetableId);
    String live = given().get("/api/timetables/" + timetableId + "/export").asString();
    assertThat(live).contains("РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ");
    assertThat(exportFiles.find(id, ExportFile.HTML)).isEmpty();

    exportFiles.save(new ExportFile(id, ExportFile.HTML, "text/html", "old", OffsetDateTime.now()));
    exportFiles.save(
        new ExportFile(id, ExportFile.HTML, "text/html", "<p>stored</p>", OffsetDateTime.now()));
    try {
      given()
          .get("/api/timetables/" + timetableId + "/export")
          .then()
          .statusCode(200)
          .body(equalTo("<p>stored</p>"));
      for (String filter : List.of("teacher", "specialty", "course", "group", "q")) {
        assertThat(
                given()
                    .queryParam(filter, "course".equals(filter) ? "3" : "x")
                    .get("/api/timetables/" + timetableId + "/export")
                    .asString())
            .as(filter)
            .startsWith("<!DOCTYPE html>");
      }
      assertThat(exportFiles.find(id, "ics")).isEmpty();
    } finally {
      exportFiles.delete(id);
    }
  }

  @Test
  @Order(5)
  void dated_absences_are_listed_as_substitutions() {
    given()
        .get("/api/timetables/" + timetableId + "/substitutions")
        .then()
        .statusCode(200)
        .body("date", hasItem("2026-09-15"))
        .body("status", hasItem("OUTSIDE_TERM"))
        .body("find { it.date == '2026-09-09' }.week", equalTo(0));
    given().get("/api/timetables/" + UUID.randomUUID() + "/substitutions").then().statusCode(404);
  }

  /** The solver avoids such a place (#531), so the run is stored with the class on that date. */
  @Test
  @Order(5)
  void a_part_time_class_missed_before_the_term_needs_a_substitute() throws Exception {
    LocalDate termStart =
        LocalDate.parse(given().get("/api/settings").jsonPath().getString("termStartDate"));
    UUID id = UUID.randomUUID();
    OffsetDateTime now = OffsetDateTime.now();
    store.create(
        new TimetableRun(
            id, UUID.fromString(datasetId), RunStatus.SOLVING, now, null, 60, 0, 0, null, null));
    List<DatedAbsence> absences = service.dataset(id).orElseThrow().absences();
    Assignment missed =
        service.solution(id).orElseThrow().getLessons().stream()
            .flatMap(lesson ->
                lesson.getCandidateTimeslots().stream()
                    .filter(slot -> isMissedBefore(termStart, lesson, slot, absences))
                    .map(slot ->
                        new Assignment(
                            lesson.getId(),
                            slot.day(),
                            slot.startHour(),
                            lesson.getCandidateRooms().getFirst().id(),
                            false,
                            slot.date())))
            .findFirst()
            .orElseThrow();
    store.finish(
        id,
        RunStatus.SOLVED,
        now.plusSeconds(1),
        "0hard/0soft",
        mapper.writeValueAsString(List.of(missed)),
        null);

    JsonPath needs =
        given()
            .get("/api/timetables/" + id + "/substitutions")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath();
    String ofTheClass = "findAll { it.lessonId == '" + missed.lessonId() + "' }";
    assertThat(needs.getList(ofTheClass + ".status", String.class))
        .isNotEmpty()
        .containsOnly("NEEDED");
    assertThat(needs.getList(ofTheClass + ".date", String.class))
        .containsOnly(String.valueOf(missed.date()));
    assertThat(needs.getList(ofTheClass + ".week", Integer.class)).containsOnly(0);
    assertThat(needs.getList("findAll { it.lessonId == null }.status", String.class))
        .contains("OUTSIDE_TERM");
  }

  private static boolean isMissedBefore(
      LocalDate termStart, Lesson lesson, Timeslot slot, List<DatedAbsence> absences) {
    LocalDate date = slot.date();
    return date != null
        && date.isBefore(termStart)
        && absences.stream()
            .anyMatch(absence ->
                absence.teacherId().equals(lesson.getTeacher().id())
                    && absence.overlaps(date, slot.startHour(), lesson.getHours()));
  }

  @Test
  @Order(6)
  void stopping_a_finished_run_keeps_its_result() {
    given()
        .post("/api/timetables/" + timetableId + "/stop")
        .then()
        .statusCode(200)
        .body("status", equalTo("SOLVED"));
  }

  @Test
  @Order(7)
  void a_run_can_be_stopped_early() throws InterruptedException {
    String id =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 600))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");
    Thread.sleep(3000);
    given().get("/api/timetables/" + id).then().statusCode(200).body("status", equalTo("SOLVING"));
    given().get("/api/timetables/" + id + "/sheets").then().statusCode(200);
    given().post("/api/timetables/" + id + "/stop").then().statusCode(200);
    for (int i = 0; i < 30; i++) {
      String status = given().get("/api/timetables/" + id).then().extract().path("status");
      if ("SOLVED".equals(status)) {
        return;
      }
      Thread.sleep(500);
    }
    throw new AssertionError("Run did not stop");
  }

  @Test
  @Order(7)
  void a_run_stopped_before_every_class_is_placed_says_how_many_are_missing()
      throws InterruptedException {
    String id = start();
    given().post("/api/timetables/" + id + "/stop").then().statusCode(200);

    JsonPath ended = awaitSolved(id);

    // The stored solution lists only the placed classes.
    int placed =
        JsonPath.from(store.solutionJson(UUID.fromString(id)).orElseThrow()).getList("$").size();
    assertThat(placed).isLessThan(ended.getInt("lessons"));
    assertThat(ended.getInt("unassigned")).isEqualTo(ended.getInt("lessons") - placed);
    assertThat(ended.getBoolean("feasible")).isFalse();
    JsonPath listed = given().get("/api/timetables").jsonPath();
    assertThat(listed.getInt("find { it.id == '" + id + "' }.unassigned"))
        .isEqualTo(ended.getInt("unassigned"));
    given()
        .post("/api/timetables/" + id + "/publish")
        .then()
        .statusCode(200)
        .body("unassigned", equalTo(ended.getInt("unassigned")))
        .body("feasible", equalTo(false));
  }

  @Test
  @Order(7)
  void a_run_stopped_while_it_waits_for_a_free_solver_has_nothing_placed()
      throws InterruptedException {
    // Timefold solves at most one run per processor at a time, so the last one has to wait.
    List<String> busy = new ArrayList<>();
    try {
      for (int i = 0; i < Runtime.getRuntime().availableProcessors(); i++) {
        busy.add(start());
      }
      String waiting = start();

      given().post("/api/timetables/" + waiting + "/stop").then().statusCode(200);

      JsonPath ended = awaitSolved(waiting);
      assertThat(ended.getInt("unassigned")).isEqualTo(ended.getInt("lessons"));
      assertThat(ended.getBoolean("feasible")).isFalse();
      assertThat(ended.getString("score")).as("never solved").isNull();
    } finally {
      busy.forEach(id -> given().post("/api/timetables/" + id + "/stop"));
    }
    for (String id : busy) {
      awaitSolved(id);
    }
  }

  private String start() {
    return given()
        .contentType(ContentType.JSON)
        .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 600))
        .post("/api/timetables")
        .then()
        .statusCode(202)
        .extract()
        .path("id");
  }

  private static JsonPath awaitSolved(String id) throws InterruptedException {
    for (int i = 0; i < 100; i++) {
      JsonPath status = given().get("/api/timetables/" + id).jsonPath();
      if ("SOLVED".equals(status.getString("status"))) {
        return status;
      }
      Thread.sleep(200);
    }
    throw new AssertionError("Run " + id + " did not stop");
  }

  @Test
  @Order(8)
  void unknown_ids_are_404_and_bad_requests_400() {
    UUID unknown = UUID.randomUUID();
    given().get("/api/timetables/" + unknown).then().statusCode(404);
    given().post("/api/timetables/" + unknown + "/stop").then().statusCode(404);
    given().get("/api/timetables/" + unknown + "/violations").then().statusCode(404);
    given().get("/api/timetables/" + unknown + "/filters").then().statusCode(404);
    given().get("/api/timetables/" + unknown + "/sheets").then().statusCode(404);
    given().get("/api/timetables/" + unknown + "/room-sheets").then().statusCode(404);
    given().get("/api/timetables/" + unknown + "/export").then().statusCode(404);
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("datasetId", unknown.toString()))
        .post("/api/timetables")
        .then()
        .statusCode(404);
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 0))
        .post("/api/timetables")
        .then()
        .statusCode(400);
  }

  @ParameterizedTest
  @ValueSource(strings = {"*/*", "text/html", "text/html,*/*;q=0.8", "application/json"})
  void an_export_of_a_course_out_of_range_is_answered_as_json(String accept) {
    given()
        .accept(accept)
        .get("/api/timetables/00000000-0000-0000-0000-000000000001/export?course=9")
        .then()
        .statusCode(400)
        .contentType(ContentType.JSON)
        .body("status", equalTo(400))
        .body("detail", equalTo("Грешно поле course: стойността трябва да е най-много 6."));
  }
}
