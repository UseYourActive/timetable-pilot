package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.FilterOptions;
import bg.tuvarna.timetable.api.model.RoomOption;
import bg.tuvarna.timetable.api.model.RoomType;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.TeacherOption;
import bg.tuvarna.timetable.commons.boundary.Tokens;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.export.control.SheetBuilder;
import bg.tuvarna.timetable.export.entity.SheetFilter;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import bg.tuvarna.timetable.render.control.HtmlRenderer;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import bg.tuvarna.timetable.students.entity.StudentList;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/**
 * The sheets of an ended timetable are built once per version and kept in memory (ticket #423):
 * search, reading, the filtered export and the lookup only filter them. The counter {@code
 * timetable_sheets_built_total} shows every real build. Tests without {@code @TestSecurity} call as
 * an anonymous visitor (Q004).
 */
@QuarkusTest
@Tag("component")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SheetCacheResourceTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject DatasetService datasets;
  @Inject ObjectMapper mapper;
  @Inject MeterRegistry registry;
  @Inject SettingsStore settings;
  @Inject CalendarStore calendar;

  private UUID datasetId;
  private String placed;

  /**
   * Imports the sample once and places every class at its first start time and room, but every
   * second part-time class at its last one: a week without classes has no sheet (ticket #497), and
   * these stay inside a period that moves by a week.
   */
  @BeforeEach
  void sample() throws Exception {
    if (datasetId != null) {
      return;
    }
    datasetId = datasets.importExport(Fixtures.sampleExport(), "sheet cache").id();
    Timetable empty = service.solution(solved("[]")).orElseThrow();
    List<Assignment> assignments = new ArrayList<>();
    int dated = 0;
    for (Lesson lesson : empty.getLessons()) {
      Timeslot slot = lesson.getCandidateTimeslots().getFirst();
      if (slot.isDated() && dated++ % 2 == 1) {
        slot = lesson.getCandidateTimeslots().getLast();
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
    placed = mapper.writeValueAsString(assignments);
  }

  // ------------------------------------------------------------------ counter

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void two_reads_build_once_and_a_following_search_builds_nothing() {
    UUID id = solved(placed);
    double before = built();

    given().get(url(id) + "/sheets").then().statusCode(200);
    given().get(url(id) + "/sheets").then().statusCode(200);

    assertThat(built()).isEqualTo(before + 1);
    JsonPath options =
        given().get(url(id) + "/filters").then().statusCode(200).extract().jsonPath();
    for (Map<String, Object> filter : filters(options)) {
      given().queryParams(filter).get(url(id) + "/filters").then().statusCode(200);
      given().queryParams(filter).get(url(id) + "/sheets").then().statusCode(200);
      given().queryParams(filter).get(url(id) + "/export").then().statusCode(200);
    }
    assertThat(built()).isEqualTo(before + 1);
    assertThat(given().get("/q/metrics").then().statusCode(200).extract().asString())
        .contains("timetable_sheets_built_total");
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void ten_parallel_first_reads_build_once() throws Exception {
    UUID id = solved(placed);
    double before = built();
    ExecutorService pool = Executors.newFixedThreadPool(10);
    try {
      List<Future<Integer>> reads = new ArrayList<>();
      for (int i = 0; i < 10; i++) {
        reads.add(
            pool.submit(() -> given().get(url(id) + "/sheets").then().extract().statusCode()));
      }
      for (Future<Integer> read : reads) {
        assertThat(read.get(60, TimeUnit.SECONDS)).isEqualTo(200);
      }
    } finally {
      pool.shutdownNow();
    }
    assertThat(built()).isEqualTo(before + 1);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void ten_reads_after_a_publish_that_replaced_another_build_once() throws Exception {
    UUID older = solved(oneClassElsewhere());
    UUID newer = solved(placed);
    service.publish(older);
    service.publish(newer);
    double before = built();

    for (int i = 0; i < 10; i++) {
      String path = i % 2 == 0 ? "/sheets" : "/room-sheets";
      List<Object> moved =
          given()
              .get(url(newer) + path)
              .then()
              .statusCode(200)
              .extract()
              .jsonPath()
              .getList("entries.flatten().findAll { it.earlier != null }.lessonId");
      assertThat(moved).isNotEmpty();
    }

    assertThat(built()).isEqualTo(before + 1);
  }

  /** The placed classes, the first one in the last of its start times. */
  private String oneClassElsewhere() throws Exception {
    List<Assignment> assignments =
        new ArrayList<>(List.of(mapper.readValue(placed, Assignment[].class)));
    Assignment first = assignments.getFirst();
    Lesson lesson =
        service.solution(solved("[]")).orElseThrow().getLessons().stream()
            .filter(candidate -> candidate.getId().equals(first.lessonId()))
            .findFirst()
            .orElseThrow();
    Timeslot slot = lesson.getCandidateTimeslots().getLast();
    assignments.set(
        0,
        new Assignment(
            first.lessonId(), slot.day(), slot.startHour(), first.roomId(), false, slot.date()));
    return mapper.writeValueAsString(assignments);
  }

  // ------------------------------------------------------------------ same answers

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void answers_are_those_built_from_the_scored_solution_for_every_filter() throws Exception {
    UUID id = solved(placed);
    JsonPath options =
        given().get(url(id) + "/filters").then().statusCode(200).extract().jsonPath();
    List<Map<String, Object>> filters = new ArrayList<>();
    filters.add(Map.of());
    filters.addAll(filters(options));
    assertThat(filters).hasSize(10);

    for (Map<String, Object> filter : filters) {
      SheetFilter sheetFilter = sheetFilter(filter);
      String sheets =
          given()
              .queryParams(filter)
              .get(url(id) + "/sheets")
              .then()
              .statusCode(200)
              .extract()
              .asString();
      assertThat(mapper.readTree(sheets))
          .as("sheets %s", filter)
          .isEqualTo(mapper.readTree(mapper.writeValueAsString(expectedSheets(id, sheetFilter))));
      String values =
          given()
              .queryParams(filter)
              .get(url(id) + "/filters")
              .then()
              .statusCode(200)
              .extract()
              .asString();
      assertThat(mapper.readTree(values))
          .as("filters %s", filter)
          .isEqualTo(mapper.readTree(mapper.writeValueAsString(expectedOptions(id, sheetFilter))));
      if (!filter.isEmpty()) {
        String html =
            given()
                .queryParams(filter)
                .get(url(id) + "/export")
                .then()
                .statusCode(200)
                .extract()
                .asString();
        assertThat(html)
            .as("export %s", filter)
            .isEqualTo(
                HtmlRenderer.render(
                    expectedSheets(id, sheetFilter), new GridResource().getTimeGrid()));
      }
    }
  }

  /** The sheets as the resource built them before #423: from the solution with its score. */
  private List<Sheet> expectedSheets(UUID id, SheetFilter filter) {
    Timetable timetable = service.solution(id).orElseThrow();
    ImportResult dataset = service.dataset(id).orElseThrow();
    return SheetBuilder.filter(
            SheetBuilder.build(timetable, dataset.courseProjects(), dataset.specialties()),
            filter,
            teachers(timetable))
        .stream()
        .map(TimetablesResource::sheet)
        .toList();
  }

  /** The filter values as the resource built them before #423, with every room (#185). */
  private FilterOptions expectedOptions(UUID id, SheetFilter filter) {
    Timetable timetable = service.solution(id).orElseThrow();
    Map<String, Teacher> teachers = teachers(timetable);
    var values =
        SheetBuilder.values(
            SheetBuilder.filter(SheetBuilder.build(timetable, List.of()), filter, teachers),
            teachers);
    return new FilterOptions()
        .teachers(
            values.teachers().entrySet().stream()
                .map(e -> new TeacherOption().id(e.getKey()).name(e.getValue()))
                .sorted(Comparator.comparing(TeacherOption::getName))
                .toList())
        .specialties(values.specialties())
        .courses(values.courses())
        .groups(values.groups())
        .studyForms(values.studyForms())
        .academicYears(values.academicYears())
        .departments(values.departments())
        .faculties(values.faculties())
        .rooms(
            timetable.getRooms().stream()
                .sorted(Comparator.comparing(Room::id))
                .map(room ->
                    new RoomOption()
                        .id(room.id())
                        .type(RoomType.fromValue(room.type().name()))
                        .capacity(room.capacity()))
                .toList());
  }

  private static Map<String, Teacher> teachers(Timetable timetable) {
    Map<String, Teacher> teachers = new TreeMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      teachers.putIfAbsent(lesson.getTeacher().id(), lesson.getTeacher());
    }
    return teachers;
  }

  /** One filter per criterion of F11, each with the first value the timetable offers. */
  private static List<Map<String, Object>> filters(JsonPath options) {
    List<Map<String, Object>> filters = new ArrayList<>();
    filters.add(Map.of("teacher", options.getString("teachers[0].id")));
    filters.add(Map.of("specialty", options.getString("specialties[0]")));
    filters.add(Map.of("course", options.getInt("courses[0]")));
    filters.add(Map.of("group", options.getString("groups[0]")));
    filters.add(Map.of("q", options.getString("teachers[0].name").split(" ")[0]));
    filters.add(Map.of("studyForm", options.getString("studyForms[0]")));
    filters.add(Map.of("academicYear", options.getString("academicYears[0]")));
    filters.add(Map.of("department", options.getString("departments[0]")));
    filters.add(Map.of("faculty", options.getString("faculties[0]")));
    filters.forEach(filter -> assertThat(filter.values()).allMatch(Objects::nonNull));
    return filters;
  }

  private static SheetFilter sheetFilter(Map<String, Object> filter) {
    return new SheetFilter(
        (String) filter.get("teacher"),
        (String) filter.get("specialty"),
        (Integer) filter.get("course"),
        (String) filter.get("group"),
        (String) filter.get("q"),
        (String) filter.get("studyForm"),
        (String) filter.get("academicYear"),
        (String) filter.get("department"),
        (String) filter.get("faculty"));
  }

  // ------------------------------------------------------------------ what drops an entry

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void after_a_move_by_hand_the_sheets_show_the_class_at_its_new_place() {
    UUID id = solved(placed);
    Lesson lesson =
        service.solution(id).orElseThrow().getLessons().stream()
            .filter(l -> !l.getCandidateTimeslots().getFirst().isDated())
            .filter(l -> l.getCandidateTimeslots().size() > 1)
            .findFirst()
            .orElseThrow();
    Timeslot target = lesson.getCandidateTimeslots().getLast();
    assertThat(entry(id, lesson.getId()))
        .containsEntry("day", lesson.getCandidateTimeslots().getFirst().day().name())
        .containsEntry("startHour", lesson.getCandidateTimeslots().getFirst().startHour());
    double before = built();

    Map<String, Object> move = new HashMap<>();
    move.put("lessonId", lesson.getId());
    move.put("day", target.day().name());
    move.put("startHour", target.startHour());
    move.put("version", 0);
    move.put("preview", false);
    given()
        .contentType(ContentType.JSON)
        .body(move)
        .post(url(id) + "/moves")
        .then()
        .statusCode(200)
        .body("version", equalTo(1));

    assertThat(entry(id, lesson.getId()))
        .containsEntry("day", target.day().name())
        .containsEntry("startHour", target.startHour());
    assertThat(built()).isEqualTo(before + 1);
  }

  @Test
  void a_visitor_sees_the_date_without_the_class_at_the_next_request_until_it_is_withdrawn() {
    UUID id = solved(placed);
    service.publish(id, "maria");
    Lesson lesson =
        service.assignments(id).orElseThrow().getLessons().stream()
            .filter(l -> !l.isDated() && l.getWeeks().equals(WeekSet.fullTerm()))
            .findFirst()
            .orElseThrow();
    StudentGroup group = lesson.getGroups().getFirst();
    staff()
        .contentType("text/csv; charset=UTF-8")
        .body(
            StudentList.HEADER
                + "\n90000887;%s;%d;%s;%s\n"
                    .formatted(group.specialty(), group.course(), group.language(), group.label()))
        .put("/api/datasets/" + datasetId + "/students")
        .then()
        .statusCode(200);
    List<String> addresses =
        List.of(url(id) + "/sheets", url(id) + "/room-sheets", "/api/students/90000887/timetable");
    addresses.forEach(
        address -> assertThat(dates(address, lesson.getId())).containsOnly(List.of()));
    LocalDate date = teachingDate(lesson.getDay());

    String record =
        staff()
            .contentType(ContentType.JSON)
            .body(Map.of("lessonId", lesson.getId(), "date", date.toString()))
            .post(url(id) + "/lesson-cancellations")
            .then()
            .statusCode(200)
            .extract()
            .path("id");
    try {
      for (String address : addresses) {
        assertThat(dates(address, lesson.getId()))
            .as(address)
            .isNotEmpty()
            .containsOnly(List.of(date.toString()));
        assertThat(given().get(address).asString())
            .doesNotContain(record, "maria", "createdBy", "createdAt", "\"reason\"");
      }
    } finally {
      staff().delete(url(id) + "/lesson-cancellations/" + record).then().statusCode(204);
    }
    addresses.forEach(
        address -> assertThat(dates(address, lesson.getId())).containsOnly(List.of()));
  }

  /**
   * What a visitor reads in {@code cancelledDates} of every entry of the class; an empty list
   * stands for an entry without the field. The field is never empty, and no other class has it.
   */
  private static List<List<String>> dates(String address, String lessonId) {
    List<Map<String, Object>> entries =
        given()
            .get(address)
            .then()
            .statusCode(200)
            .extract()
            .jsonPath()
            .getList(
                address.startsWith("/api/students")
                    ? "sheets.entries.flatten()"
                    : "entries.flatten()");
    assertThat(entries).anyMatch(entry -> lessonId.equals(entry.get("lessonId")));
    List<List<String>> dates = new ArrayList<>();
    for (Map<String, Object> entry : entries) {
      @SuppressWarnings("unchecked")
      List<String> found = (List<String>) entry.get("cancelledDates");
      if (entry.containsKey("cancelledDates")) {
        assertThat(entry).containsEntry("lessonId", lessonId);
        assertThat(found).isNotEmpty();
      }
      if (lessonId.equals(entry.get("lessonId"))) {
        dates.add(found == null ? List.of() : found);
      }
    }
    return dates;
  }

  /** The first teaching day of the term on this weekday, from the second week on. */
  private LocalDate teachingDate(DayOfWeek day) {
    LocalDate date = settings.termStart().with(DayOfWeek.MONDAY).plusWeeks(1).with(day);
    while (isFree(date)) {
      date = date.plusWeeks(1);
    }
    return date;
  }

  private boolean isFree(LocalDate date) {
    return calendar.calendar().days().stream()
        .anyMatch(day -> !date.isBefore(day.first()) && !date.isAfter(day.last()));
  }

  private static RequestSpecification staff() {
    return given().auth().oauth2(Tokens.of("maria", "staff"));
  }

  private Map<String, Object> entry(UUID id, String lessonId) {
    List<Map<String, Object>> entries =
        given()
            .get(url(id) + "/sheets")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath()
            .getList("entries.flatten().findAll { it.lessonId == '" + lessonId + "' }");
    assertThat(entries).isNotEmpty();
    return entries.getFirst();
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_run_that_is_solving_is_read_from_its_live_best_solution_every_time() {
    String id =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 60))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");
    try {
      double before = built();
      given().get("/api/timetables/" + id + "/sheets").then().statusCode(200);
      given().get("/api/timetables/" + id + "/filters").then().statusCode(200);
      given().get("/api/timetables/" + id).then().body("status", equalTo("SOLVING"));

      assertThat(built()).isEqualTo(before + 2);
    } finally {
      given().post("/api/timetables/" + id + "/stop").then().statusCode(200);
      awaitEnd(UUID.fromString(id));
    }
  }

  @Test
  void after_a_published_timetable_is_cancelled_an_anonymous_read_is_401_without_a_build() {
    UUID id = solved(placed);
    service.publish(id, "maria");
    given().get(url(id) + "/sheets").then().statusCode(200);
    given().get(url(id) + "/filters").then().statusCode(200);
    double before = built();

    service.cancel(id, "maria");

    given().get(url(id) + "/sheets").then().statusCode(401);
    given().get(url(id) + "/filters").then().statusCode(401);
    given().queryParam("group", "1").get(url(id) + "/export").then().statusCode(401);
    assertThat(built()).isEqualTo(before);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void cancelling_through_the_api_drops_the_entry() {
    UUID id = solved(placed);
    given().post(url(id) + "/publish").then().statusCode(200);
    given().get(url(id) + "/sheets").then().statusCode(200);
    double before = built();

    given().post(url(id) + "/cancel").then().statusCode(200);
    given().get(url(id) + "/sheets").then().statusCode(200);
    given().get(url(id) + "/sheets").then().statusCode(200);

    assertThat(built()).isEqualTo(before + 1);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void after_the_settings_change_the_part_time_sheets_show_dates_of_the_new_period() {
    UUID id = solved(placed);
    JsonPath settings = given().get("/api/settings").then().statusCode(200).extract().jsonPath();
    LocalDate termStart = LocalDate.parse(settings.getString("termStartDate"));
    LocalDate partStart = LocalDate.parse(settings.getString("partTimeStartDate"));
    LocalDate partEnd = LocalDate.parse(settings.getString("partTimeEndDate"));
    List<LocalDate> old = partTimeDates(id);
    assertThat(old)
        .isNotEmpty()
        .allMatch(date -> !date.isBefore(partStart) && !date.isAfter(partEnd));
    try {
      double before = built();
      put(Map.of("termStartDate", termStart.plusWeeks(1).toString()));
      partTimeDates(id);
      assertThat(built()).as("the first teaching day alone drops the sheets").isEqualTo(before + 1);

      LocalDate newStart = partStart.plusWeeks(1);
      LocalDate newEnd = partEnd.plusWeeks(1);
      put(
          Map.of(
              "termStartDate", termStart.plusWeeks(2).toString(),
              "partTimeStartDate", newStart.toString(),
              "partTimeEndDate", newEnd.toString()));

      List<LocalDate> moved = partTimeDates(id);
      assertThat(moved)
          .isNotEmpty()
          .isNotEqualTo(old)
          .allMatch(date -> !date.isBefore(newStart) && !date.isAfter(newEnd));
    } finally {
      put(
          Map.of(
              "termStartDate", termStart.toString(),
              "partTimeStartDate", partStart.toString(),
              "partTimeEndDate", partEnd.toString()));
    }
  }

  private static void put(Map<String, Object> settings) {
    given()
        .contentType(ContentType.JSON)
        .body(settings)
        .put("/api/settings")
        .then()
        .statusCode(200);
  }

  /** The dates of the days of every part-time sheet, sorted, without repeats. */
  private static List<LocalDate> partTimeDates(UUID id) {
    List<String> dates =
        given()
            .get(url(id) + "/sheets")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath()
            .getList("days.flatten().findAll { it.date != null }.date");
    return dates.stream().map(LocalDate::parse).distinct().sorted().toList();
  }

  // ------------------------------------------------------------------ access

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_timetable_is_404_for_staff() {
    UUID unknown = UUID.randomUUID();
    given().get(url(unknown) + "/sheets").then().statusCode(404);
    given().get(url(unknown) + "/filters").then().statusCode(404);
    given().queryParam("group", "1").get(url(unknown) + "/export").then().statusCode(404);
  }

  @Test
  void an_unknown_timetable_is_401_for_an_anonymous_visitor() {
    UUID unknown = UUID.randomUUID();
    given().get(url(unknown) + "/sheets").then().statusCode(401);
    given().get(url(unknown) + "/filters").then().statusCode(401);
    given().queryParam("group", "1").get(url(unknown) + "/export").then().statusCode(401);
  }

  // ------------------------------------------------------------------ helpers

  private double built() {
    Counter counter = registry.find("timetable.sheets.built").counter();
    return counter == null ? 0 : counter.count();
  }

  private UUID solved(String solution) {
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
        id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", solution, null);
    return id;
  }

  private void awaitEnd(UUID id) {
    for (int i = 0; i < 100; i++) {
      if (store.find(id).orElseThrow().status() != RunStatus.SOLVING) {
        return;
      }
      try {
        Thread.sleep(100);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return;
      }
    }
  }

  private static String url(UUID id) {
    return "/api/timetables/" + id;
  }
}
