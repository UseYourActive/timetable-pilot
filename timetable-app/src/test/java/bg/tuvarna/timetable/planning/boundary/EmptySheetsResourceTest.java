package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.students.control.LookupLimiter;
import bg.tuvarna.timetable.students.entity.StudentList;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.path.json.JsonPath;
import jakarta.inject.Inject;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * No sheet without classes leaves the server (ticket #497). The sample is placed with every
 * part-time class in the first or the third week of the period, so the second week is empty for
 * every part-time group.
 */
@QuarkusTest
@Tag("component")
@TestSecurity(user = "maria", roles = "staff")
class EmptySheetsResourceTest {

  private static final DateTimeFormatter LABEL = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject DatasetService datasets;
  @Inject LookupLimiter limiter;
  @Inject ObjectMapper mapper;

  private UUID datasetId;
  private UUID id;
  private LocalDate firstMonday;
  private List<Lesson> lessons;

  @BeforeEach
  void placeInTheFirstAndThirdWeek() throws Exception {
    limiter.reset();
    datasetId = datasets.importExport(Fixtures.sampleExport(), "empty sheets").id();
    id = UUID.randomUUID();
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
    lessons = service.solution(id).orElseThrow().getLessons();
    firstMonday =
        partTimeLessons().stream()
            .flatMap(lesson -> lesson.getCandidateTimeslots().stream())
            .map(Timeslot::date)
            .min(LocalDate::compareTo)
            .orElseThrow()
            .with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    List<Assignment> assignments = new ArrayList<>();
    int dated = 0;
    for (Lesson lesson : lessons) {
      Timeslot slot = lesson.getCandidateTimeslots().getFirst();
      if (slot.isDated()) {
        int week = dated++ % 2 == 0 ? 0 : 2;
        slot =
            lesson.getCandidateTimeslots().stream()
                .filter(candidate -> week(candidate.date()) == week)
                .findFirst()
                .orElseThrow();
      }
      assignments.add(
          new Assignment(
              lesson.getId(),
              slot.day(),
              slot.startHour(),
              lesson.getCandidateRooms().getFirst().id(),
              false,
              slot.date()));
    }
    store.finish(
        id,
        RunStatus.SOLVED,
        run.createdAt().plusSeconds(1),
        "0hard/0soft",
        mapper.writeValueAsString(assignments),
        null);
  }

  private long week(LocalDate date) {
    return ChronoUnit.DAYS.between(firstMonday, date) / 7;
  }

  private List<Lesson> partTimeLessons() {
    return lessons.stream()
        .filter(lesson -> lesson.getCandidateTimeslots().getFirst().isDated())
        .toList();
  }

  private String url(String part) {
    return "/api/timetables/" + id + part;
  }

  private static void assertNoEmptySheet(JsonPath json, String sheets) {
    assertThat(json.getList(sheets + "entries", List.class))
        .isNotEmpty()
        .allSatisfy(entries -> assertThat(entries).isNotEmpty());
  }

  @Test
  void sheets_leave_out_the_empty_week_and_keep_the_numbers_of_the_others() {
    for (Map<String, String> filter :
        List.of(Map.<String, String>of(), Map.of("studyForm", "PART_TIME"))) {
      JsonPath json =
          given()
              .queryParams(filter)
              .get(url("/sheets"))
              .then()
              .statusCode(200)
              .extract()
              .jsonPath();

      assertNoEmptySheet(json, "");
      assertThat(json.getList("findAll { s -> s.days.any { it.date != null } }.key", String.class))
          .anyMatch(key -> key.endsWith("/1"))
          .anyMatch(key -> key.endsWith("/3"))
          .noneMatch(key -> key.endsWith("/2"));
    }
  }

  @Test
  void the_export_draws_no_empty_week_with_and_without_a_filter() {
    for (Map<String, String> filter :
        List.of(Map.<String, String>of(), Map.of("studyForm", "PART_TIME"))) {
      String html =
          given()
              .queryParams(filter)
              .get(url("/export"))
              .then()
              .statusCode(200)
              .extract()
              .asString();

      assertThat(html)
          .contains(LABEL.format(firstMonday), LABEL.format(firstMonday.plusWeeks(2)))
          .doesNotContain(LABEL.format(firstMonday.plusWeeks(1).plusDays(1)));
    }
  }

  @Test
  void the_lookup_by_faculty_number_leaves_out_the_empty_week() {
    StudentGroup group = partTimeLessons().getFirst().getGroups().getFirst();
    given()
        .contentType("text/csv; charset=UTF-8")
        .body(
            StudentList.HEADER
                + "\n"
                + String.join(
                    ";",
                    "90000497",
                    group.specialty(),
                    String.valueOf(group.course()),
                    group.language(),
                    group.label())
                + "\n")
        .put("/api/datasets/" + datasetId + "/students")
        .then()
        .statusCode(200);
    given().post(url("/publish")).then().statusCode(200);

    JsonPath json =
        given().get("/api/students/90000497/timetable").then().statusCode(200).extract().jsonPath();

    assertThat(json.getString("timetableId")).isEqualTo(id.toString());
    assertNoEmptySheet(json, "sheets.");
    assertThat(json.getList("sheets.key", String.class)).noneMatch(key -> key.endsWith("/2"));
  }

  @Test
  void the_filters_still_offer_every_specialty_course_and_study_form_with_a_class() {
    JsonPath json = given().get(url("/filters")).then().statusCode(200).extract().jsonPath();
    List<StudentGroup> groups =
        lessons.stream().flatMap(lesson -> lesson.getGroups().stream()).distinct().toList();

    assertThat(json.getList("specialties", String.class))
        .containsExactlyInAnyOrderElementsOf(
            groups.stream().map(StudentGroup::specialty).distinct().toList());
    assertThat(json.getList("courses", Integer.class))
        .containsExactlyInAnyOrderElementsOf(
            groups.stream().map(StudentGroup::course).distinct().toList());
    assertThat(json.getList("studyForms", String.class)).containsExactly("FULL_TIME", "PART_TIME");
  }
}
