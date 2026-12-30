package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.students.control.LookupLimiter;
import bg.tuvarna.timetable.students.entity.StudentList;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ExtractableResponse;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * A student's own timetable by faculty number (F10, ticket #42), with synthetic numbers on the
 * sample export. Each test imports the sample under its own specialty name, so no other test's
 * published timetable has its groups.
 */
@QuarkusTest
@Tag("component")
// Staff by default, to import and publish; the access rules per role are tested in AccessTest.
@TestSecurity(user = "maria", roles = "staff")
class StudentsResourceTest {

  private static final String SIT = "Софтуерни и интернет технологии";

  @Inject TimetableStore store;
  @Inject DatasetService datasets;
  @Inject LookupLimiter limiter;
  @Inject TimetableService service;
  @Inject ObjectMapper mapper;
  @Inject EntityManager em;

  private String specialty;
  private UUID datasetId;
  private StudentGroup groupB;

  @BeforeEach
  void importSample() {
    limiter.reset();
    specialty = "Тест " + UUID.randomUUID();
    String id =
        given()
            .contentType(ContentType.JSON)
            .body(
                Fixtures.sampleJson()
                    .replace("\"name\": \"" + SIT + "\"", "\"name\": \"" + specialty + "\"")
                    .replace("\"name\":\"" + SIT + "\"", "\"name\":\"" + specialty + "\""))
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id");
    datasetId = UUID.fromString(id);
    groupB =
        datasets.load(datasetId).orElseThrow().lessons().stream()
            .flatMap(l -> l.groups().stream())
            .filter(g -> g.specialty().equals(specialty) && g.subgroup().equals("б"))
            .sorted()
            .findFirst()
            .orElseThrow();
  }

  private String csv(String... lines) {
    return StudentList.HEADER + "\n" + String.join("\n", lines) + "\n";
  }

  private String line(String number, StudentGroup group, String label) {
    return number
        + ";"
        + group.specialty()
        + ";"
        + group.course()
        + ";"
        + group.language()
        + ";"
        + label;
  }

  private void importStudents(String body) {
    given()
        .contentType("text/csv; charset=UTF-8")
        .body(body)
        .put("/api/datasets/" + datasetId + "/students")
        .then()
        .log()
        .ifValidationFails()
        .statusCode(200);
  }

  @Test
  void a_known_number_returns_the_published_sheet_of_its_own_subgroup() {
    importStudents(
        csv(
            line("90000001", groupB, groupB.group() + "а"),
            line("90000002", groupB, groupB.label())));
    UUID published = solved();
    given().post("/api/timetables/" + published + "/publish").then().statusCode(200);

    given()
        .get("/api/students/90000002/timetable")
        .then()
        .statusCode(200)
        .body("timetableId", equalTo(published.toString()))
        .body("subgroup", equalTo("б"))
        .body("sheets.specialty", everyItem(equalTo(specialty)))
        .body("sheets.course", everyItem(equalTo(groupB.course())))
        .body("sheets.group", everyItem(equalTo(groupB.group())))
        .body("sheets[0].subgroups", contains("б"))
        .body("sheets[0].days", notNullValue());
    given()
        .get("/api/students/90000001/timetable")
        .then()
        .statusCode(200)
        .body("subgroup", equalTo("а"))
        .body("sheets[0].subgroups", contains("а"));
  }

  @Test
  void the_synthetic_example_file_fits_the_sample_export() throws java.io.IOException {
    String sample =
        given()
            .contentType(ContentType.JSON)
            .body(Fixtures.sampleJson())
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id");
    given()
        .contentType("text/csv; charset=UTF-8")
        .body(
            java.nio.file.Files.readString(
                Fixtures.SAMPLE.resolveSibling("synthetic/students.csv"),
                java.nio.charset.StandardCharsets.UTF_8))
        .put("/api/datasets/" + sample + "/students")
        .then()
        .log()
        .ifValidationFails()
        .statusCode(200)
        .body("students", equalTo(208))
        .body("groups", equalTo(104));
  }

  @Test
  void the_import_answers_with_counts_and_an_unknown_dataset_is_404() {
    given()
        .contentType("text/csv; charset=UTF-8")
        .body(
            csv(line("90000011", groupB, groupB.label()), line("90000012", groupB, groupB.label())))
        .put("/api/datasets/" + datasetId + "/students")
        .then()
        .statusCode(200)
        .body("students", equalTo(2))
        .body("groups", equalTo(1));
    given()
        .contentType("text/csv; charset=UTF-8")
        .body(csv())
        .put("/api/datasets/" + UUID.randomUUID() + "/students")
        .then()
        .statusCode(404);
  }

  @Test
  void a_draft_is_never_returned_and_looks_like_an_unknown_number() {
    importStudents(csv(line("90000021", groupB, groupB.label())));
    UUID draft = solved();

    ExtractableResponse<Response> drafted =
        given().get("/api/students/90000021/timetable").then().statusCode(404).extract();
    ExtractableResponse<Response> unknown =
        given().get("/api/students/90000099/timetable").then().statusCode(404).extract();
    ExtractableResponse<Response> malformed =
        given().get("/api/students/no%20such/timetable").then().statusCode(404).extract();

    org.assertj.core.api.Assertions.assertThat(drafted.asString())
        .isEqualTo(unknown.asString())
        .isEqualTo(malformed.asString())
        .doesNotContain("90000021");

    given().post("/api/timetables/" + draft + "/publish").then().statusCode(200);
    given().post("/api/timetables/" + draft + "/cancel").then().statusCode(200);
    given().get("/api/students/90000021/timetable").then().statusCode(404);
  }

  @Test
  void a_file_with_a_repeated_number_or_an_unknown_group_is_refused_with_line_numbers() {
    importStudents(csv(line("90000031", groupB, groupB.label())));

    given()
        .contentType("text/csv; charset=UTF-8")
        .body(
            csv(
                line("90000032", groupB, groupB.label()),
                line("90000033", groupB, "9я"),
                line("90000032", groupB, groupB.label())))
        .put("/api/datasets/" + datasetId + "/students")
        .then()
        .statusCode(400)
        .body("detail", containsString("Ред 3: няма подгрупа 9я"))
        .body("detail", containsString("Ред 4: номерът 90000032 се повтаря (вече е на ред 2)"));

    UUID published = solved();
    given().post("/api/timetables/" + published + "/publish").then().statusCode(200);
    given().get("/api/students/90000031/timetable").then().statusCode(200);
  }

  @Test
  void too_many_lookups_give_429_for_known_and_unknown_numbers_alike() {
    importStudents(csv(line("90000041", groupB, groupB.label())));
    UUID published = solved();
    given().post("/api/timetables/" + published + "/publish").then().statusCode(200);

    for (int i = 0; i < 30; i++) {
      given()
          .get("/api/students/" + (i % 2 == 0 ? "90000041" : "90000098") + "/timetable")
          .then()
          .statusCode(not(equalTo(429)));
    }
    String known =
        given()
            .get("/api/students/90000041/timetable")
            .then()
            .statusCode(429)
            .header("Retry-After", notNullValue())
            .body("status", equalTo(429))
            .extract()
            .path("detail");
    String unknown =
        given()
            .get("/api/students/90000098/timetable")
            .then()
            .statusCode(429)
            .extract()
            .path("detail");
    org.assertj.core.api.Assertions.assertThat(known).isEqualTo(unknown);
  }

  @Test
  void two_imports_at_once_leave_one_of_the_two_lists() throws Exception {
    // 100 numbers are in both lists: the primary key would refuse the second insert.
    List<String> one = numbers(91000000, 300);
    List<String> other = numbers(91000200, 300);
    String oneFile = file(one);
    String otherFile = file(other);

    for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
      SimultaneousSaves.bothAnswer200(() -> send(oneFile), () -> send(otherFile));

      assertThat(storedNumbers()).isIn(one, other);
    }
  }

  @Test
  void a_refused_file_keeps_the_stored_list_and_the_next_import_works() {
    importStudents(csv(line("90000051", groupB, groupB.label())));

    send(csv(line("90000052", groupB, groupB.label()), line("90000053", groupB, "9я")))
        .then()
        .statusCode(400);
    assertThat(storedNumbers()).containsExactly("90000051");

    importStudents(csv(line("90000054", groupB, groupB.label())));
    assertThat(storedNumbers()).containsExactly("90000054");
  }

  @Test
  void a_class_that_moved_since_the_previous_timetable_has_its_earlier_place() {
    importStudents(csv(line("90000061", groupB, groupB.label())));
    UUID older = solved(true);
    UUID newer = solved(false);
    service.publish(older);
    assertThat(earlier("90000061")).isEmpty();

    service.publish(newer);

    Map<String, Object> found = earlier("90000061");
    Map<String, Object> before =
        given()
            .queryParam("against", older.toString())
            .get("/api/timetables/" + newer + "/changes")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath()
            .<Map<String, Object>>getList("lines")
            .stream()
            .filter(line -> "MOVED".equals(line.get("kind")))
            .collect(Collectors.toMap(line -> (String) line.get("lessonId"), l -> l.get("before")));
    assertThat(found).isNotEmpty();
    assertThat(before).containsAllEntriesOf(found);
  }

  /** The earlier places in the timetable found by number, by class. */
  private static Map<String, Object> earlier(String number) {
    Map<String, Object> places = new HashMap<>();
    given()
        .get("/api/students/" + number + "/timetable")
        .then()
        .statusCode(200)
        .extract()
        .jsonPath()
        .<Map<String, Object>>getList("sheets.entries.flatten()")
        .stream()
        .filter(entry -> entry.containsKey("earlier"))
        .forEach(entry -> places.put((String) entry.get("lessonId"), entry.get("earlier")));
    return places;
  }

  private static List<String> numbers(int first, int count) {
    return IntStream.range(first, first + count).mapToObj(String::valueOf).toList();
  }

  private String file(List<String> numbers) {
    return csv(
        numbers.stream()
            .map(number -> line(number, groupB, groupB.label()))
            .toArray(String[]::new));
  }

  private Response send(String body) {
    return given()
        .contentType("text/csv; charset=UTF-8")
        .body(body)
        .put("/api/datasets/" + datasetId + "/students");
  }

  private List<String> storedNumbers() {
    return em.createNativeQuery(
            "select faculty_number from student order by faculty_number", String.class)
        .getResultList();
  }

  /**
   * Every class at its first (or last) start time and its first room: a timetable without classes
   * has no sheets.
   */
  private String placed(UUID id, boolean last) {
    List<Assignment> assignments =
        service.solution(id).orElseThrow().getLessons().stream()
            .map(lesson -> {
              List<Timeslot> slots = lesson.getCandidateTimeslots();
              Timeslot slot = last ? slots.getLast() : slots.getFirst();
              return new Assignment(
                  lesson.getId(),
                  slot.day(),
                  slot.startHour(),
                  lesson.getCandidateRooms().getFirst().id(),
                  false,
                  slot.date());
            })
            .toList();
    try {
      return mapper.writeValueAsString(assignments);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  private UUID solved() {
    return solved(false);
  }

  private UUID solved(boolean last) {
    UUID id = UUID.randomUUID();
    TimetableRun run =
        new TimetableRun(
            id,
            datasetId,
            RunStatus.SOLVING,
            OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
            null,
            60,
            0,
            0,
            null,
            null);
    store.create(run);
    store.finish(
        id,
        RunStatus.SOLVED,
        run.createdAt().plusSeconds(1),
        "0hard/0soft",
        placed(id, last),
        null);
    return id;
  }
}
