package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.commons.boundary.Tokens;
import bg.tuvarna.timetable.planning.control.LessonCancellationService;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/** Weekly classes that are not held on one date, through the API (F2, #886). */
@QuarkusTest
@Tag("component")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class LessonCancellationsResourceTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject LessonCancellationService cancellations;
  @Inject ObjectMapper mapper;
  @Inject CalendarStore calendar;
  @Inject SettingsStore settings;
  @Inject EntityManager entityManager;

  private UUID datasetId;
  private AcademicCalendar savedCalendar;
  private LocalDate termStart;

  /** A two-hour class every week without an absence of its teacher, and one only in odd weeks. */
  private Lesson weekly;

  private Lesson odd;
  private Lesson partTime;
  private DatedAbsence absence;
  private Lesson absentClass;

  @BeforeEach
  void sample() throws Exception {
    savedCalendar = calendar.calendar();
    calendar.replace(List.of());
    termStart = settings.termStart();
    if (datasetId == null) {
      datasetId = importSample();
      pickClasses(service.assignments(solved(datasetId)).orElseThrow());
    }
    // Each test starts with a dataset without records.
    QuarkusTransaction.requiringNew()
        .run(() ->
            entityManager.createNativeQuery("delete from lesson_cancellation").executeUpdate());
  }

  @AfterEach
  void restoreCalendar() {
    calendar.replace(savedCalendar.days());
  }

  private static UUID importSample() throws Exception {
    return UUID.fromString(
        staff()
            .contentType(ContentType.JSON)
            .body(Fixtures.sampleJson())
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id"));
  }

  private void pickClasses(Timetable timetable) {
    List<DatedAbsence> absences = service.dataset(solved(datasetId)).orElseThrow().absences();
    List<Lesson> classes = timetable.getLessons();
    weekly =
        classes.stream()
            .filter(l -> l.getWeeks().equals(WeekSet.fullTerm()) && l.getHours() == 2)
            .filter(l -> l.getCandidateRooms().size() > 1)
            .filter(
                l -> absences.stream().noneMatch(a -> a.teacherId().equals(l.getTeacher().id())))
            .findFirst()
            .orElseThrow();
    odd =
        classes.stream()
            .filter(l -> l.getWeeks().equals(WeekSet.fullTerm().oddWeeks()))
            .findFirst()
            .orElseThrow();
    partTime =
        classes.stream()
            .filter(l -> l.getCandidateTimeslots().getFirst().isDated())
            .findFirst()
            .orElseThrow();
    for (DatedAbsence candidate : absences) {
      if (candidate.date().isBefore(termStart)
          || !TimeGrid.DAYS.contains(candidate.date().getDayOfWeek())) {
        continue;
      }
      for (Lesson lesson : classes) {
        if (lesson.getTeacher().id().equals(candidate.teacherId())
            && lesson.getWeeks().equals(WeekSet.fullTerm())
            && startIn(lesson, candidate) != null) {
          absence = candidate;
          absentClass = lesson;
          return;
        }
      }
    }
    throw new AssertionError("no absence in the term of a teacher with a weekly class");
  }

  /** A start time at which the class overlaps the absence. */
  private static @Nullable Timeslot startIn(Lesson lesson, DatedAbsence absence) {
    return lesson.getCandidateTimeslots().stream()
        .filter(slot -> slot.day() == absence.date().getDayOfWeek())
        .filter(slot -> TimeGrid.hour(slot.startHour()).overlaps(absence.from(), absence.to()))
        .findFirst()
        .orElse(null);
  }

  // ------------------------------------------------------------------ marking

  @Test
  void a_marked_class_is_stored_with_user_and_time_and_listed_as_applying() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);

    String record =
        post(id, weekly, date)
            .then()
            .statusCode(200)
            .body("lessonId", equalTo(weekly.getId()))
            .body("date", equalTo(date.toString()))
            .body("dayLabel", equalTo("вторник"))
            .body("start", equalTo("09:15"))
            .body("end", equalTo("11:00"))
            .body("subject", equalTo(weekly.getSpec().subject()))
            .body("typeLabel", equalTo(weekly.getType().label()))
            .body("teacherName", equalTo(weekly.getTeacher().name()))
            .body("groups", hasSize(weekly.getGroups().size()))
            .body("createdBy", equalTo("maria"))
            .body("createdAt", notNullValue())
            .body("applies", equalTo(true))
            .body("$", not(hasKey("reason")))
            .extract()
            .asString();

    // The class is in no line of the substitutions, and the list answers the same record.
    staff()
        .get(url(id) + "/substitutions")
        .then()
        .statusCode(200)
        .body("findAll { it.lessonId == '" + weekly.getId() + "' }", empty());
    String list = list(id).then().statusCode(200).body("$", hasSize(1)).extract().asString();
    assertThat(list).isEqualTo("[" + record + "]");
    assertThat(rows()).isEqualTo(1);
  }

  @Test
  void the_records_are_sorted_by_date_then_by_hour() {
    UUID id =
        published(place(weekly, DayOfWeek.TUESDAY, 3), place(absentClass, DayOfWeek.TUESDAY, 1));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);
    post(id, weekly, date.plusWeeks(1)).then().statusCode(200);
    post(id, weekly, date).then().statusCode(200);
    post(id, absentClass, date).then().statusCode(200);

    assertThat(list(id).jsonPath().getList("lessonId"))
        .isEqualTo(List.of(absentClass.getId(), weekly.getId(), weekly.getId()));
  }

  @Test
  void a_second_mark_answers_the_first_record() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);

    String first = post(id, weekly, date).then().statusCode(200).extract().asString();
    String second = post(id, weekly, date).then().statusCode(200).extract().asString();

    assertThat(second).isEqualTo(first);
    assertThat(rows()).isEqualTo(1);
  }

  @Test
  void two_marks_at_once_leave_one_record() throws Exception {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    for (int week = 1; week <= 10; week++) {
      LocalDate date = date(DayOfWeek.TUESDAY, week);
      SimultaneousSaves.bothAnswer200(() -> post(id, weekly, date), () -> post(id, weekly, date));
      assertThat(rows()).isEqualTo(week);
    }
  }

  @Test
  void marking_and_withdrawing_leave_the_timetable_and_write_one_event_each() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    String before = staff().get(url(id)).then().statusCode(200).extract().asString();
    int events = store.events(id).size();

    String record =
        post(id, weekly, date(DayOfWeek.TUESDAY, 2)).then().statusCode(200).extract().path("id");
    assertThat(staff().get(url(id)).asString()).isEqualTo(before);
    assertThat(store.events(id)).hasSize(events + 1);
    post(id, weekly, date(DayOfWeek.TUESDAY, 2)).then().statusCode(200);
    assertThat(store.events(id)).hasSize(events + 1);
    delete(id, record).then().statusCode(204);

    assertThat(staff().get(url(id)).asString()).isEqualTo(before);
    assertThat(store.events(id)).hasSize(events + 2);
    list(id).then().statusCode(200).body("$", empty());
  }

  @Test
  void marking_writes_one_event_for_each_draft_and_none_for_another_dataset() throws Exception {
    UUID replaced = published(place(weekly, DayOfWeek.TUESDAY, 3));
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    UUID draft = solved(datasetId, place(weekly, DayOfWeek.TUESDAY, 5));
    UUID secondDraft = solved(datasetId);
    UUID other = solved(importSample());

    post(id, weekly, date(DayOfWeek.TUESDAY, 2)).then().statusCode(200);

    assertThat(List.of(id, draft, secondDraft))
        .allSatisfy(run -> assertThat(store.events(run)).hasSize(2));
    assertThat(List.of(replaced, other))
        .allSatisfy(run -> assertThat(store.events(run)).hasSize(1));
  }

  @Test
  void when_the_record_or_an_event_cannot_be_stored_neither_is_there() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);
    String tooLongUser = "x".repeat(101);
    String tooLongRequestNumber = "x".repeat(65);

    assertThatThrownBy(() -> cancellations.cancel(id, weekly.getId(), date, tooLongUser))
        .isInstanceOf(RuntimeException.class);
    assertThat(rows()).isZero();
    assertThat(store.events(id)).hasSize(1);

    assertThatThrownBy(() ->
            RequestNumber.within(
                tooLongRequestNumber,
                () -> cancellations.cancel(id, weekly.getId(), date, "maria")))
        .isInstanceOf(RuntimeException.class);
    assertThat(rows()).isZero();
    assertThat(store.events(id)).hasSize(1);
  }

  // ------------------------------------------------------------------ the sheets

  @Test
  void a_corrected_timetable_has_the_date_in_its_sheets_only_at_the_same_day_and_hour() {
    UUID before = solved(datasetId, place(weekly, DayOfWeek.TUESDAY, 3));
    assertThat(datesInSheets(before)).containsOnly(List.of());
    markedInAFirstTimetable();
    UUID after = solved(datasetId, place(weekly, DayOfWeek.TUESDAY, 3));
    UUID otherHour = solved(datasetId, place(weekly, DayOfWeek.TUESDAY, 5));
    UUID otherDay = solved(datasetId, place(weekly, DayOfWeek.WEDNESDAY, 3));
    String date = date(DayOfWeek.TUESDAY, 2).toString();

    for (UUID corrected : List.of(before, after)) {
      assertThat(datesInSheets(corrected)).containsOnly(List.of(date));
      service.publish(corrected, "maria");
      assertThat(datesInSheets(corrected)).containsOnly(List.of(date));
    }
    for (UUID corrected : List.of(otherHour, otherDay)) {
      assertThat(datesInSheets(corrected)).containsOnly(List.of());
      service.publish(corrected, "maria");
      assertThat(datesInSheets(corrected)).containsOnly(List.of());
    }
  }

  @Test
  void a_date_that_becomes_a_non_teaching_day_leaves_the_sheets() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);
    post(id, weekly, date).then().statusCode(200);
    assertThat(datesInSheets(id)).containsOnly(List.of(date.toString()));

    calendar.replace(List.of(new NonTeachingDay("Празник", date, date)));

    assertThat(datesInSheets(id)).containsOnly(List.of());
  }

  /** The dates of each entry of the weekly class on the sheets of groups and rooms. */
  private List<List<String>> datesInSheets(UUID id) {
    List<List<String>> dates = new ArrayList<>();
    for (String sheets : List.of("/sheets", "/room-sheets")) {
      List<Map<String, Object>> entries =
          staff()
              .get(url(id) + sheets)
              .then()
              .statusCode(200)
              .extract()
              .jsonPath()
              .getList("entries.flatten().findAll { it.lessonId == '" + weekly.getId() + "' }");
      assertThat(entries).isNotEmpty();
      for (Map<String, Object> entry : entries) {
        @SuppressWarnings("unchecked")
        List<String> found = (List<String>) entry.getOrDefault("cancelledDates", List.of());
        dates.add(found);
      }
    }
    return dates;
  }

  @Test
  void only_the_line_of_a_marked_class_is_cancelled_in_the_substitutions() {
    Timeslot slot = startIn(absentClass, absence);
    UUID id = published(place(absentClass, slot.day(), slot.startHour()));
    String line =
        "find { it.lessonId == '"
            + absentClass.getId()
            + "' && it.date == '"
            + absence.date()
            + "' }";
    staff()
        .get(url(id) + "/substitutions")
        .then()
        .body(line, notNullValue())
        .body("findAll { it.containsKey('cancelled') }", empty());

    post(id, absentClass, absence.date()).then().statusCode(200);

    staff()
        .get(url(id) + "/substitutions")
        .then()
        .body(line + ".cancelled", equalTo(true))
        .body(
            "findAll { it.containsKey('cancelled') }.collect { it.lessonId + it.date }.unique()",
            equalTo(List.of(absentClass.getId() + absence.date())));
  }

  // ------------------------------------------------------------------ refusals

  @Test
  void a_class_that_is_not_held_on_the_date_is_refused_with_the_reason() {
    LocalDate dated = partTime.getCandidateTimeslots().getFirst().date();
    Map<String, Object> onDate = place(partTime, dated.getDayOfWeek(), 2);
    onDate.put("date", dated.toString());
    UUID id =
        published(place(weekly, DayOfWeek.TUESDAY, 3), place(odd, DayOfWeek.WEDNESDAY, 3), onDate);
    LocalDate tuesday = date(DayOfWeek.TUESDAY, 3);

    refused(post(id, "nope", tuesday.toString()), "Няма такова занятие");
    refused(post(id, absentClass, tuesday), "няма ден, час и зала");
    refused(post(id, partTime, dated), "задочно");
    refused(post(id, weekly, tuesday.plusDays(1)), "Денят на занятието е вторник");
    refused(post(id, odd, date(DayOfWeek.WEDNESDAY, 2)), "не се провежда в седмица 2");
    refused(post(id, weekly, date(DayOfWeek.TUESDAY, 0)), "преди началото на семестъра");
    calendar.replace(List.of(new NonTeachingDay("Празник", tuesday, tuesday)));
    refused(post(id, weekly, tuesday), "неучебен ден: Празник");
    assertThat(rows()).isZero();
  }

  private static void refused(Response answer, String reason) {
    answer.then().statusCode(400).body("detail", containsString(reason));
  }

  @Test
  void a_timetable_that_is_not_published_is_a_conflict() {
    UUID draft = solved(datasetId, place(weekly, DayOfWeek.TUESDAY, 3));
    UUID cancelled = published(place(weekly, DayOfWeek.TUESDAY, 3));
    service.cancel(cancelled, "maria");
    UUID solving = started(datasetId);
    UUID failed = started(datasetId);
    store.finish(failed, RunStatus.FAILED, OffsetDateTime.now(ZoneOffset.UTC), null, null, "boom");

    for (UUID id : List.of(draft, cancelled, solving, failed)) {
      post(id, weekly, date(DayOfWeek.TUESDAY, 2))
          .then()
          .statusCode(409)
          .body("detail", containsString("не е публикуван"));
    }
    assertThat(rows()).isZero();
  }

  @Test
  void unknown_timetables_and_records_are_not_found() throws Exception {
    UUID unknown = UUID.randomUUID();
    list(unknown).then().statusCode(404).body("detail", containsString("Няма разпис"));
    post(unknown, weekly, date(DayOfWeek.TUESDAY, 2)).then().statusCode(404);

    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    String record =
        post(id, weekly, date(DayOfWeek.TUESDAY, 2)).then().statusCode(200).extract().path("id");
    UUID other = solved(importSample());
    delete(id, unknown.toString())
        .then()
        .statusCode(404)
        .body("detail", containsString("отпаднало занятие"));
    delete(unknown, record).then().statusCode(404);
    delete(other, record).then().statusCode(404);
    list(other).then().statusCode(200).body("$", empty());
    assertThat(rows()).isEqualTo(1);
  }

  @Test
  void only_staff_and_admin_may_use_the_records() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);
    String record =
        send(as("ivan", "admin"), id, weekly.getId(), date.toString())
            .then()
            .statusCode(200)
            .body("createdBy", equalTo("ivan"))
            .extract()
            .path("id");
    String path = url(id) + "/lesson-cancellations";

    given().get(path).then().statusCode(401);
    send(given(), id, weekly.getId(), date.toString()).then().statusCode(401);
    given().delete(path + "/" + record).then().statusCode(401);
    as("student", "student").get(path).then().statusCode(403);
    send(as("student", "student"), id, weekly.getId(), date.toString()).then().statusCode(403);
    as("student", "student").delete(path + "/" + record).then().statusCode(403);

    as("ivan", "admin").get(path).then().statusCode(200).body("$", hasSize(1));
    as("ivan", "admin").delete(path + "/" + record).then().statusCode(204);
  }

  // ------------------------------------------------------------------ a corrected timetable

  @Test
  void a_corrected_timetable_with_the_class_at_the_same_time_keeps_the_record() {
    String record = markedInAFirstTimetable();
    Map<String, Object> otherRoom = place(weekly, DayOfWeek.TUESDAY, 3);
    otherRoom.put("roomId", weekly.getCandidateRooms().get(1).id());

    list(published(otherRoom))
        .then()
        .statusCode(200)
        .body("$", hasSize(1))
        .body("[0].id", equalTo(record))
        .body("[0].applies", equalTo(true))
        .body("[0]", not(hasKey("reason")));
  }

  @Test
  void a_record_that_no_longer_fits_stays_with_the_reason_also_on_a_draft() {
    String record = markedInAFirstTimetable();
    Map<String, Map<String, Object>> corrections = new HashMap<>();
    corrections.put("Денят на занятието е сряда", place(weekly, DayOfWeek.WEDNESDAY, 3));
    corrections.put(
        "започва в 11:15, а е отбелязано за 09:15", place(weekly, DayOfWeek.TUESDAY, 5));
    corrections.put("няма ден, час и зала", place(odd, DayOfWeek.TUESDAY, 3));

    corrections.forEach((reason, place) -> {
      UUID id = solved(datasetId, place);
      String draft = doesNotApply(id, record, reason);
      service.publish(id, "maria");
      assertThat(doesNotApply(id, record, reason)).isEqualTo(draft);
    });

    delete(solved(datasetId), record).then().statusCode(204);
    assertThat(rows()).isZero();
  }

  private static String doesNotApply(UUID id, String record, String reason) {
    return list(id)
        .then()
        .statusCode(200)
        .body("$", hasSize(1))
        .body("[0].id", equalTo(record))
        .body("[0].applies", equalTo(false))
        .body("[0].start", equalTo("09:15"))
        .body("[0].reason", containsString(reason))
        .extract()
        .asString();
  }

  @Test
  void marking_again_at_the_new_hour_updates_the_record() {
    String record = markedInAFirstTimetable();
    UUID corrected = published(place(weekly, DayOfWeek.TUESDAY, 5));

    post(corrected, weekly, date(DayOfWeek.TUESDAY, 2))
        .then()
        .statusCode(200)
        .body("id", equalTo(record))
        .body("start", equalTo("11:15"))
        .body("applies", equalTo(true));

    list(corrected)
        .then()
        .body("$", hasSize(1))
        .body("[0].id", equalTo(record))
        .body("[0].start", equalTo("11:15"))
        .body("[0].applies", equalTo(true));
  }

  @Test
  void a_date_that_becomes_a_non_teaching_day_ends_the_record() {
    UUID id = published(place(weekly, DayOfWeek.TUESDAY, 3));
    LocalDate date = date(DayOfWeek.TUESDAY, 2);
    post(id, weekly, date).then().statusCode(200);

    calendar.replace(List.of(new NonTeachingDay("Празник", date, date)));

    list(id)
        .then()
        .statusCode(200)
        .body("[0].applies", equalTo(false))
        .body("[0].reason", containsString("неучебен ден: Празник"));
  }

  /** The id of the record of the weekly class, made for Tuesday at 9:15 in week 2. */
  private String markedInAFirstTimetable() {
    return post(published(place(weekly, DayOfWeek.TUESDAY, 3)), weekly, date(DayOfWeek.TUESDAY, 2))
        .then()
        .statusCode(200)
        .extract()
        .path("id");
  }

  // ------------------------------------------------------------------ helpers

  /** The date of a weekday in a teaching week; week 0 is the one before the term. */
  private LocalDate date(DayOfWeek day, int week) {
    return termStart.with(DayOfWeek.MONDAY).plusWeeks(week - 1L).with(day);
  }

  private static Map<String, Object> place(Lesson lesson, DayOfWeek day, int startHour) {
    Map<String, Object> place = new HashMap<>();
    place.put("lessonId", lesson.getId());
    place.put("day", day.name());
    place.put("startHour", startHour);
    place.put("roomId", lesson.getCandidateRooms().getFirst().id());
    return place;
  }

  @SafeVarargs
  private UUID published(Map<String, Object>... places) {
    UUID id = solved(datasetId, places);
    service.publish(id, "maria");
    return id;
  }

  @SafeVarargs
  private UUID solved(UUID dataset, Map<String, Object>... places) {
    UUID id = started(dataset);
    try {
      String solution = mapper.writeValueAsString(new ArrayList<>(List.of(places)));
      store.finish(
          id, RunStatus.SOLVED, OffsetDateTime.now(ZoneOffset.UTC), "0hard/0soft", solution, null);
    } catch (java.io.IOException e) {
      throw new java.io.UncheckedIOException(e);
    }
    return id;
  }

  private UUID started(UUID dataset) {
    UUID id = UUID.randomUUID();
    store.create(
        new TimetableRun(
            id,
            dataset,
            RunStatus.SOLVING,
            OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
            null,
            60,
            0,
            0,
            null,
            null));
    return id;
  }

  private long rows() {
    return QuarkusTransaction.requiringNew()
        .call(() ->
            ((Number)
                    entityManager
                        .createNativeQuery("select count(*) from lesson_cancellation")
                        .getSingleResult())
                .longValue());
  }

  private static RequestSpecification as(String user, String role) {
    return given().auth().oauth2(Tokens.of(user, role));
  }

  private static RequestSpecification staff() {
    return as("maria", "staff");
  }

  private static Response list(UUID id) {
    return staff().get(url(id) + "/lesson-cancellations");
  }

  private static Response post(UUID id, Lesson lesson, LocalDate date) {
    return post(id, lesson.getId(), date.toString());
  }

  private static Response post(UUID id, String lessonId, String date) {
    return send(staff(), id, lessonId, date);
  }

  private static Response send(RequestSpecification as, UUID id, String lessonId, String date) {
    return as.contentType(ContentType.JSON)
        .body(Map.of("lessonId", lessonId, "date", date))
        .post(url(id) + "/lesson-cancellations");
  }

  private static Response delete(UUID id, String record) {
    return staff().delete(url(id) + "/lesson-cancellations/" + record);
  }

  private static String url(UUID id) {
    return "/api/timetables/" + id;
  }
}
