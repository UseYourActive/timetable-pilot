package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.control.ExamSessionInput;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.export.control.ExamCalendarFileStore;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.students.control.LookupLimiter;
import bg.tuvarna.timetable.students.control.StudentExamLookup;
import bg.tuvarna.timetable.students.entity.StudentList;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * A student's own exams by faculty number (F8, F10, ticket #493). Each test imports the sample
 * under its own specialty name and exam sessions with the groups of that import, so no other test's
 * published exam schedule has its groups.
 */
@QuarkusTest
@Tag("component")
// Staff by default, to import; the lookups themselves run without a login (unauthenticated()).
@TestSecurity(user = "maria", roles = "staff")
class StudentExamsResourceTest {

  private static final String SIT = "Софтуерни и интернет технологии";
  private static final String FULL = "90000501";
  private static final String OTHER_SUBGROUP = "90000502";
  private static final String PART = "90000503";
  private static final String NOT_SITTING = "90000504";

  @Inject DatasetService datasets;
  @Inject ExamScheduleService service;
  @Inject ExamStore store;
  @Inject ExamCalendarFileStore calendars;
  @Inject LookupLimiter limiter;
  @Inject RoomCatalog rooms;
  @Inject TimetableStore timetableStore;
  @Inject TimetableService timetables;
  @Inject EntityManager em;
  @Inject MeterRegistry registry;

  private String specialty;
  private UUID datasetId;
  private StudentGroup groupB;
  private StudentGroup partTime;

  @BeforeEach
  void importSampleAndStudents() {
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
    var dataset = datasets.load(datasetId).orElseThrow();
    groupB =
        dataset.lessons().stream()
            .flatMap(l -> l.groups().stream())
            .filter(g -> g.specialty().equals(specialty) && g.subgroup().equals("б"))
            .sorted()
            .findFirst()
            .orElseThrow();
    partTime =
        dataset.partTimeLessons().stream()
            .map(LessonSpec::groups)
            .flatMap(List::stream)
            // The sample has part-time groups in other specialties than the renamed one.
            .filter(g -> g.specialty().endsWith(LessonAssembler.PART_TIME_SUFFIX))
            .sorted()
            .findFirst()
            .orElseThrow();
    StudentGroup otherCohort =
        dataset.lessons().stream()
            .flatMap(l -> l.groups().stream())
            .filter(
                g -> g.specialty().equals(specialty) && !g.cohortKey().equals(groupB.cohortKey()))
            .sorted()
            .findFirst()
            .orElseThrow();
    given()
        .contentType("text/csv; charset=UTF-8")
        .body(
            StudentList.HEADER
                + "\n"
                + String.join(
                    "\n",
                    line(FULL, groupB, groupB.group() + "а"),
                    line(OTHER_SUBGROUP, groupB, groupB.label()),
                    line(PART, partTime, partTime.label()),
                    line(NOT_SITTING, otherCohort, otherCohort.label()))
                + "\n")
        .put("/api/datasets/" + datasetId + "/students")
        .then()
        .log()
        .ifValidationFails()
        .statusCode(200);
  }

  @Test
  void a_full_time_subgroup_gets_its_whole_group_and_own_subgroup_by_date_with_its_calendars() {
    UUID published = published(fullTimeSession("ft"));
    UUID draft =
        solved(session(StudyForm.FULL_TIME, List.of(exam("draft-only", groupOf(""), null))));
    UUID cancelled =
        published(session(StudyForm.FULL_TIME, List.of(exam("cancelled-only", groupOf(""), null))));
    service.cancel(cancelled, "maria");
    StudentGroup whole =
        new StudentGroup(specialty, groupB.course(), groupB.language(), groupB.group(), "");
    String wholeKey =
        StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, whole.toString());
    StudentGroup own =
        new StudentGroup(specialty, groupB.course(), groupB.language(), groupB.group(), "а");
    String ownKey =
        StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, own.toString());
    file(published, wholeKey, whole.toString());
    file(published, ownKey, own.toString());
    file(
        published,
        StudentExamLookup.groupCalendarKey(
            ExamKind.REGULAR, StudyForm.FULL_TIME, groupB.toString()),
        groupB.toString());
    file(published, "exam-teacher-0123456789abcdef", "Преподавател 1");
    file(draft, wholeKey, whole.toString());

    var response =
        given()
            .get("/api/students/" + FULL + "/exams")
            .then()
            .log()
            .ifValidationFails()
            .statusCode(200)
            .body("group", equalTo(own.toString()))
            .body("exams.exam.id", contains("ft-whole", "ft-own", "ft-resit-linked", "ft-unplaced"))
            .body("exams.examScheduleId", everyItem(equalTo(published.toString())))
            .body("exams.studyForm", everyItem(equalTo("FULL_TIME")))
            .body("exams[0].exam.date", equalTo("2027-01-25"))
            .body("exams[0].exam.start", equalTo("13:30"))
            .body("exams[1].exam.date", equalTo("2027-01-27"))
            .body("exams[1].exam.start", equalTo("08:00"))
            .body("exams[3].exam.date", nullValue())
            .body("calendars.key", containsInAnyOrder(wholeKey, ownKey))
            .body(
                "calendars.url",
                containsInAnyOrder(
                    "/api/exam-calendars/" + wholeKey, "/api/exam-calendars/" + ownKey))
            .extract();
    assertThat(response.<List<String>>path("exams.exam.id"))
        .doesNotContain(
            "ft-other-subgroup",
            "ft-other-group",
            "ft-resit-teacher",
            "draft-only",
            "cancelled-only");

    given()
        .get("/api/students/" + OTHER_SUBGROUP + "/exams")
        .then()
        .statusCode(200)
        .body(
            "exams.exam.id",
            contains("ft-whole", "ft-other-subgroup", "ft-resit-linked", "ft-unplaced"));
  }

  @Test
  void a_part_time_student_gets_the_course_exams_and_their_resits_with_empty_calendars() {
    published(fullTimeSession("ft"));
    String base = partTime.specialty().replace(LessonAssembler.PART_TIME_SUFFIX, "");
    Map<String, Object> course =
        Map.of(
            "specialty",
            base,
            "course",
            partTime.course(),
            "language",
            partTime.language(),
            "group",
            "з");
    Map<String, Object> otherCourse =
        Map.of(
            "specialty",
            base,
            "course",
            partTime.course() + 1,
            "language",
            partTime.language(),
            "group",
            "з");
    UUID published =
        published(
            session(
                StudyForm.PART_TIME,
                List.of(
                    exam("pt-regular", course, "2027-01-26T08:00"),
                    resit("pt-resit", "pt-regular", course),
                    exam("pt-other-course", otherCourse, "2027-01-25T08:00"))));

    given()
        .get("/api/students/" + PART + "/exams")
        .then()
        .log()
        .ifValidationFails()
        .statusCode(200)
        .body("group", equalTo(partTime.toString()))
        .body("exams.exam.id", contains("pt-regular", "pt-resit"))
        .body("exams.exam.kind", contains("REGULAR", "RESIT"))
        .body("exams.examScheduleId", everyItem(equalTo(published.toString())))
        .body("exams.studyForm", everyItem(equalTo("PART_TIME")))
        .body("calendars", empty());
  }

  @Test
  void unknown_malformed_and_unmatched_numbers_and_drafts_get_the_same_404() {
    solved(fullTimeSession("draft"));

    String drafted = notFound(FULL);
    String unmatched = notFound(NOT_SITTING);
    String unknown = notFound("90000599");
    String malformed = notFound("abc!");

    assertThat(drafted)
        .isEqualTo(unmatched)
        .isEqualTo(unknown)
        .isEqualTo(malformed)
        .contains("Няма публикувани изпити за този факултетен номер")
        .doesNotContain(FULL);
  }

  @Test
  void a_schedule_is_built_once_and_is_gone_after_it_is_cancelled() {
    published(fullTimeSession("old"));
    lookedUp(FULL);
    double before = built();

    UUID added = published(session(StudyForm.FULL_TIME, List.of(exam("new", groupOf(""), null))));

    assertThat(lookedUp(FULL)).contains("old-whole", "new");
    assertThat(built()).isEqualTo(before + 1);
    assertThat(lookedUp(FULL)).contains("old-whole", "new");
    assertThat(lookedUp(OTHER_SUBGROUP)).contains("old-other-subgroup", "new");
    assertThat(built()).isEqualTo(before + 1);
    assertThat(given().get("/q/metrics").then().statusCode(200).extract().asString())
        .contains("timetable_published_exams_built_total");

    service.cancel(added, "maria");

    assertThat(lookedUp(FULL)).contains("old-whole").doesNotContain("new");
    assertThat(built()).isEqualTo(before + 1);
  }

  @Test
  void a_newer_schedule_of_the_same_session_replaces_the_places_of_the_older_one() {
    UUID session = imported(session(StudyForm.FULL_TIME, List.of(exam("e", groupOf(""), null))));
    UUID older = solved(session, placedAt("e", "2027-01-25"));
    service.publish(older, "maria");
    assertPlace(older, "2027-01-25");

    UUID newer = solved(session, placedAt("e", "2027-01-28"));
    assertPlace(older, "2027-01-25"); // the draft changes nothing
    service.publish(newer, "maria");

    assertPlace(newer, "2027-01-28");
  }

  @Test
  void a_calendar_stored_after_the_first_lookup_is_in_the_next_answer() {
    UUID published = published(fullTimeSession("ft"));
    given().get("/api/students/" + FULL + "/exams").then().body("calendars", empty());
    double before = built();
    String whole =
        new StudentGroup(specialty, groupB.course(), groupB.language(), groupB.group(), "")
            .toString();
    String key = StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, whole);

    file(published, key, whole);

    given().get("/api/students/" + FULL + "/exams").then().body("calendars.key", contains(key));
    assertThat(built()).isEqualTo(before);
  }

  @Test
  void ten_parallel_first_lookups_build_each_schedule_once() throws Exception {
    published(fullTimeSession("first"));
    lookedUp(FULL);
    double before = built();
    published(fullTimeSession("second"));
    published(fullTimeSession("third"));

    ExecutorService pool = Executors.newFixedThreadPool(10);
    try {
      List<Future<List<String>>> lookups = new ArrayList<>();
      for (int i = 0; i < 10; i++) {
        lookups.add(pool.submit(() -> lookedUp(FULL)));
      }
      for (Future<List<String>> lookup : lookups) {
        assertThat(lookup.get(30, TimeUnit.SECONDS))
            .contains("first-whole", "second-whole", "third-whole");
      }
    } finally {
      pool.shutdownNow();
    }

    assertThat(built()).isEqualTo(before + 2);
  }

  @Test
  void timetable_and_exam_lookups_count_against_one_limit_without_a_login() throws Exception {
    // Each lookup reads every published exam schedule, and every published timetable until one has
    // the group: with those of earlier classes it gets slower with every new class (#964).
    List<UUID> others = publishedExamSchedules();
    setPublication(others, Publication.DRAFT);
    UUID timetable = null;
    try {
      published(fullTimeSession("ft"));
      timetable = publishedTimetable();
      for (int i = 0; i < 30; i++) {
        given()
            .get("/api/students/" + FULL + (i % 2 == 0 ? "/exams" : "/timetable"))
            .then()
            .statusCode(200);
      }
      given()
          .get("/api/students/" + FULL + "/exams")
          .then()
          .statusCode(429)
          .header("Retry-After", notNullValue())
          .body("status", equalTo(429));
      given().get("/api/students/" + FULL + "/timetable").then().statusCode(429);
    } finally {
      setPublication(others, Publication.PUBLISHED);
      if (timetable != null) {
        timetables.cancel(timetable);
      }
    }
  }

  // ------------------------------------------------------------------ fixtures

  private static List<String> lookedUp(String number) {
    return given()
        .get("/api/students/" + number + "/exams")
        .then()
        .statusCode(200)
        .extract()
        .path("exams.exam.id");
  }

  private static void assertPlace(UUID examSchedule, String date) {
    given()
        .get("/api/students/" + FULL + "/exams")
        .then()
        .statusCode(200)
        .body("exams.examScheduleId", contains(examSchedule.toString()))
        .body("exams.exam.date", contains(date));
  }

  private double built() {
    Counter counter = registry.find("timetable.published.exams.built").counter();
    return counter == null ? 0 : counter.count();
  }

  private String placedAt(String exam, String date) {
    String room = rooms.rooms().getFirst().id();
    return """
    [{"examId": "%s", "date": "%s", "start": "08:00", "roomId": "%s"}]\
    """
        .formatted(exam, date, room);
  }

  private String notFound(String number) {
    return given()
        .get("/api/students/" + number + "/exams")
        .then()
        .statusCode(404)
        .extract()
        .asString();
  }

  private static String line(String number, StudentGroup group, String label) {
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

  private Map<String, Object> groupOf(String subgroup) {
    return Map.of(
        "specialty", specialty,
        "course", groupB.course(),
        "language", groupB.language(),
        "group", groupB.group(),
        "subgroup", subgroup);
  }

  /** The full-time session: two matching exams, a subgroup and a group of others, two resits. */
  private Map<String, Object> fullTimeSession(String prefix) {
    Map<String, Object> otherGroup =
        Map.of(
            "specialty",
            specialty,
            "course",
            groupB.course(),
            "language",
            groupB.language(),
            "group",
            "99");
    return session(
        StudyForm.FULL_TIME,
        List.of(
            exam(prefix + "-other-subgroup", groupOf("б"), "2027-01-26T08:00"),
            exam(prefix + "-own", groupOf("а"), "2027-01-27T08:00"),
            exam(prefix + "-whole", groupOf(""), "2027-01-25T13:30"),
            exam(prefix + "-other-group", otherGroup, "2027-01-25T08:00"),
            exam(prefix + "-unplaced", groupOf(""), null),
            resit(prefix + "-resit-linked", prefix + "-whole", null),
            resit(prefix + "-resit-teacher", null, null)));
  }

  private static Map<String, Object> session(StudyForm form, List<Map<String, Object>> exams) {
    return Map.of(
        "synthetic",
        true,
        "session",
        Map.of(
            "kind",
            "REGULAR",
            "studyForm",
            form.name(),
            "firstDay",
            "2027-01-25",
            "lastDay",
            "2027-02-12",
            "startTimes",
            List.of("08:00", "13:30"),
            "minDaysBetween",
            1),
        "exams",
        exams);
  }

  private static int examiner;

  private static Map<String, Object> exam(
      String id, Map<String, Object> group, @Nullable String at) {
    Map<String, Object> exam = base(id);
    exam.put("groups", List.of(group));
    fix(exam, at);
    return exam;
  }

  private static Map<String, Object> resit(
      String id, @Nullable String regularId, @Nullable Map<String, Object> group) {
    Map<String, Object> exam = base(id);
    exam.put("kind", "RESIT");
    if (regularId != null) {
      exam.put("resitOf", regularId);
    }
    if (group != null) {
      exam.put("groups", List.of(group));
    }
    fix(exam, id.endsWith("resit-linked") ? "2027-02-03T08:00" : null);
    return exam;
  }

  private static Map<String, Object> base(String id) {
    Map<String, Object> exam = new java.util.HashMap<>();
    exam.put("id", id);
    exam.put("discipline", "Дисциплина " + id);
    exam.put("examiners", List.of("Преподавател " + (++examiner)));
    exam.put("students", 20);
    exam.put("durationHours", 2);
    return exam;
  }

  private static void fix(Map<String, Object> exam, @Nullable String at) {
    if (at != null) {
      String[] parts = at.split("T");
      exam.put("fixed", Map.of("date", parts[0], "start", parts[1]));
    }
  }

  /** A solved draft of the session; exams without a fixed slot stay unplaced. */
  private UUID solved(Map<String, Object> document) {
    return solved(imported(document), "[]");
  }

  private UUID imported(Map<String, Object> document) {
    ExamSessionInput input = Fixtures.mapper().convertValue(document, ExamSessionInput.class);
    return service.importSession(input, null).id();
  }

  private UUID solved(UUID session, String placements) {
    UUID id = UUID.randomUUID();
    ExamRun run = ExamRun.started(id, session, now(), 1, 0);
    store.create(run);
    store.finish(
        id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", placements, null, 0);
    return id;
  }

  private UUID published(Map<String, Object> document) {
    UUID id = solved(document);
    service.publish(id, "maria");
    return id;
  }

  private List<UUID> publishedExamSchedules() {
    return service.list(false).stream().filter(ExamRun::isPublic).map(ExamRun::id).toList();
  }

  /** Only the state changes, so setting it back leaves the schedules as they were. */
  private void setPublication(List<UUID> examSchedules, Publication publication) {
    QuarkusTransaction.requiringNew()
        .run(() ->
            examSchedules.forEach(id ->
                em.createNativeQuery("update exam_schedule set publication = ?1 where id = ?2")
                    .setParameter(1, publication.name())
                    .setParameter(2, id)
                    .executeUpdate()));
  }

  /** A published weekly timetable with only the classes of the group of {@link #FULL}. */
  private UUID publishedTimetable() throws Exception {
    UUID id = UUID.randomUUID();
    timetableStore.create(
        new TimetableRun(id, datasetId, RunStatus.SOLVING, now(), null, 60, 0, 0, null, null));
    List<Assignment> assignments =
        timetables.assignments(id).orElseThrow().getLessons().stream()
            .filter(lesson ->
                lesson.getGroups().stream()
                    .anyMatch(g ->
                        g.cohortKey().equals(groupB.cohortKey())
                            && g.group().equals(groupB.group())
                            && g.subgroup().equals("а")))
            .map(lesson -> {
              Timeslot slot = lesson.getCandidateTimeslots().getFirst();
              return new Assignment(
                  lesson.getId(),
                  slot.day(),
                  slot.startHour(),
                  lesson.getCandidateRooms().getFirst().id(),
                  false,
                  slot.date());
            })
            .toList();
    timetableStore.finish(
        id,
        RunStatus.SOLVED,
        now(),
        "0hard/0soft",
        Fixtures.mapper().writeValueAsString(assignments),
        null);
    timetables.publish(id);
    return id;
  }

  private void file(UUID examScheduleId, String key, String name) {
    calendars.save(
        new ExamCalendarFile(examScheduleId, key, name, "BEGIN:VCALENDAR\nEND:VCALENDAR", now()));
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
  }
}
