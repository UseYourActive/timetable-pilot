package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The classes, teachers and groups that differ between two timetables of a dataset (F2, F14). */
@QuarkusTest
@Tag("component")
// Staff, like the other endpoints that read drafts; the access rules are tested in AccessTest.
@TestSecurity(user = "maria", roles = "staff")
class TimetableChangesResourceTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject ObjectMapper mapper;

  @Test
  void a_re_solve_is_compared_with_its_source_by_default() {
    UUID dataset = importSample();
    List<Lesson> lessons = lessons(dataset);
    Lesson first = lessons.get(0);
    UUID source = solved(dataset, null, placed(first, 0), placed(lessons.get(1), 1));
    UUID resolve = solved(dataset, source, placed(first, 2), placed(lessons.get(1), 1));

    changes(resolve, null)
        .then()
        .statusCode(200)
        .body("timetableId", equalTo(resolve.toString()))
        .body("against", equalTo(source.toString()))
        .body("changed", equalTo(1))
        .body("teachers", equalTo(1))
        .body("groups", equalTo(cohorts(first)))
        .body("byTeacher[0].teacher", equalTo(first.getTeacher().name()))
        .body("byTeacher[0].count", equalTo(1))
        .body("byGroup", hasSize(cohorts(first)))
        .body("lines", hasSize(1))
        .body("lines[0].lessonId", equalTo(first.getId()))
        .body("lines[0].kind", equalTo("MOVED"))
        .body("lines[0].subject", equalTo(first.getSpec().subject()))
        .body("lines[0].teacher", equalTo(first.getTeacher().name()))
        .body("lines[0].parity", equalTo(first.getWeeks().parity().name()))
        .body("lines[0].before.day", equalTo(slot(first, 0).day().name()))
        .body("lines[0].before.startHour", equalTo(slot(first, 0).startHour()))
        .body("lines[0].before.room", equalTo(first.getCandidateRooms().get(0).id()))
        .body("lines[0].after.day", equalTo(slot(first, 2).day().name()))
        .body("lines[0].after.startHour", equalTo(slot(first, 2).startHour()))
        .body("lines[0].after.room", equalTo(first.getCandidateRooms().get(0).id()));
  }

  @Test
  void a_fresh_run_is_compared_with_the_published_run_of_its_dataset() {
    UUID dataset = importSample();
    List<Lesson> lessons = lessons(dataset);
    UUID published = solved(dataset, null, placed(lessons.get(0), 0), placed(lessons.get(1), 1));
    assertThat(service.publish(published)).isPresent();
    UUID fresh = solved(dataset, null, placed(lessons.get(1), 1), placed(lessons.get(2), 0));

    Response response = changes(fresh, null);
    response
        .then()
        .statusCode(200)
        .body("against", equalTo(published.toString()))
        .body("changed", equalTo(2))
        .body("lines.kind", org.hamcrest.Matchers.containsInAnyOrder("REMOVED", "ADDED"))
        .body("lines.find { it.kind == 'REMOVED' }.lessonId", equalTo(lessons.get(0).getId()))
        .body("lines.find { it.kind == 'REMOVED' }.after", nullValue())
        .body("lines.find { it.kind == 'ADDED' }.lessonId", equalTo(lessons.get(2).getId()))
        .body("lines.find { it.kind == 'ADDED' }.before", nullValue());
    // The same order on every call.
    assertThat(changes(fresh, null).asString()).isEqualTo(response.asString());
  }

  @Test
  void without_a_source_or_a_published_run_the_answer_is_empty() {
    UUID dataset = importSample();
    List<Lesson> lessons = lessons(dataset);
    UUID fresh = solved(dataset, null, placed(lessons.get(0), 0));

    for (UUID against : new UUID[] {null, fresh}) {
      changes(fresh, against)
          .then()
          .statusCode(200)
          .body("against", nullValue())
          .body("changed", equalTo(0))
          .body("teachers", equalTo(0))
          .body("groups", equalTo(0))
          .body("lines", empty());
    }
  }

  @Test
  void an_explicit_against_is_used_and_identical_timetables_have_no_changes() {
    UUID dataset = importSample();
    List<Lesson> lessons = lessons(dataset);
    UUID one = solved(dataset, null, placed(lessons.get(0), 0));
    UUID two = solved(dataset, null, placed(lessons.get(0), 0));
    UUID three = solved(dataset, two, placed(lessons.get(0), 1));

    changes(two, one)
        .then()
        .statusCode(200)
        .body("against", equalTo(one.toString()))
        .body("lines", empty());
    changes(three, one)
        .then()
        .statusCode(200)
        .body("against", equalTo(one.toString()))
        .body("lines[0].kind", equalTo("MOVED"));
  }

  @Test
  void an_unsolved_run_is_400() {
    UUID dataset = importSample();
    List<Lesson> lessons = lessons(dataset);
    UUID run = solved(dataset, null, placed(lessons.get(0), 0));

    UUID solving = UUID.randomUUID();
    store.create(run(solving, dataset));
    UUID failed = UUID.randomUUID();
    store.create(run(failed, dataset));
    store.finish(failed, RunStatus.FAILED, OffsetDateTime.now(ZoneOffset.UTC), null, null, "boom");
    changes(run, solving).then().statusCode(400).body("detail", containsString("завършени"));
    changes(run, failed).then().statusCode(400).body("detail", containsString("завършени"));
  }

  @Test
  void a_run_from_another_import_is_compared_with_its_source_by_content() {
    UUID older = importSample();
    UUID corrected = importOf(Fixtures.correctedSampleJson());
    List<Lesson> before = card(older);
    List<Lesson> after = card(corrected);
    // Row 4 is a twin of the removed row 0, and no place of the new run belongs to it. The others
    // follow with the ids moved on.
    Lesson partTime =
        lessons(older).stream()
            .filter(TimetableChangesResourceTest::dated)
            .findFirst()
            .orElseThrow();
    UUID source =
        solved(
            older,
            null,
            placed(before.get(4), 0),
            placed(before.get(1), 1),
            placed(before.get(2), 2),
            placed(partTime, 0));
    UUID run = solved(corrected, source, placed(after.get(0), 1), placed(after.get(1), 3));

    changes(run, null)
        .then()
        .statusCode(200)
        .body("against", equalTo(source.toString()))
        .body("lines", hasSize(2))
        .body("lines.find { it.kind == 'REMOVED' }.lessonId", equalTo(before.get(4).getId()))
        .body("lines.find { it.kind == 'MOVED' }.lessonId", equalTo(after.get(1).getId()));
  }

  @Test
  void the_classes_recognised_in_another_import_are_counted() {
    UUID older = importSample();
    UUID corrected = importOf(Fixtures.correctedSampleJson());
    UUID run = solved(older, null);

    matches(run, corrected)
        .then()
        .statusCode(200)
        .body("timetableId", equalTo(run.toString()))
        .body("datasetId", equalTo(corrected.toString()))
        .body("recognised", equalTo(250))
        .body("added", equalTo(0))
        .body("removed", equalTo(1));
    matches(solved(corrected, null), older)
        .then()
        .statusCode(200)
        .body("recognised", equalTo(250))
        .body("added", equalTo(1))
        .body("removed", equalTo(0));
    matches(run, older)
        .then()
        .statusCode(200)
        .body("recognised", equalTo(251))
        .body("added", equalTo(0))
        .body("removed", equalTo(0));
  }

  @Test
  void the_count_names_in_bulgarian_what_is_missing_or_not_solved() {
    UUID dataset = importSample();
    UUID run = solved(dataset, null);
    UUID solving = UUID.randomUUID();
    store.create(run(solving, dataset));

    matches(UUID.randomUUID(), dataset)
        .then()
        .statusCode(404)
        .body("detail", containsString("Няма разпис"));
    matches(run, UUID.randomUUID())
        .then()
        .statusCode(404)
        .body("detail", containsString("или импорт"));
    matches(solving, dataset)
        .then()
        .statusCode(409)
        .body("detail", containsString("завършен разпис"));
    given()
        .get("/api/timetables/" + run + "/class-matches")
        .then()
        .statusCode(400)
        .body("detail", containsString("Посочете импорт"));
  }

  @Test
  void an_unknown_timetable_or_against_is_404() {
    UUID dataset = importSample();
    UUID run = solved(dataset, null);

    changes(UUID.randomUUID(), null).then().statusCode(404);
    changes(UUID.randomUUID(), run).then().statusCode(404);
    changes(run, UUID.randomUUID()).then().statusCode(404);
  }

  private static Response changes(UUID id, UUID against) {
    var request = given();
    if (against != null) {
      request = request.queryParam("against", against.toString());
    }
    return request.get("/api/timetables/" + id + "/changes");
  }

  private static Response matches(UUID id, UUID dataset) {
    return given()
        .queryParam("datasetId", dataset.toString())
        .get("/api/timetables/" + id + "/class-matches");
  }

  /** The weekly classes of the perfokarta that is corrected, in the order of the import. */
  private List<Lesson> card(UUID dataset) {
    return lessons(dataset).stream()
        .filter(lesson -> lesson.getId().startsWith(Fixtures.CORRECTED_CARD + "/r"))
        .toList();
  }

  private static boolean dated(Lesson lesson) {
    return slot(lesson, 0).date() != null;
  }

  private static UUID importSample() {
    return importOf(Fixtures.sampleJson());
  }

  private static UUID importOf(String export) {
    return UUID.fromString(
        given()
            .contentType(ContentType.JSON)
            .body(export)
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id"));
  }

  private List<Lesson> lessons(UUID dataset) {
    Timetable timetable = service.solution(solved(dataset, null)).orElseThrow();
    return timetable.getLessons();
  }

  private static int cohorts(Lesson lesson) {
    return (int) lesson.getGroups().stream().map(group -> group.cohortKey()).distinct().count();
  }

  private static bg.tuvarna.timetable.planning.entity.Timeslot slot(Lesson lesson, int index) {
    return lesson.getCandidateTimeslots().get(index);
  }

  private static Assignment placed(Lesson lesson, int slot) {
    var timeslot = slot(lesson, slot);
    return new Assignment(
        lesson.getId(),
        timeslot.day(),
        timeslot.startHour(),
        lesson.getCandidateRooms().get(0).id(),
        false,
        timeslot.date());
  }

  private UUID solved(UUID dataset, UUID source, Assignment... assignments) {
    UUID id = UUID.randomUUID();
    TimetableRun run = run(id, dataset);
    store.create(source == null ? run : run.from(source));
    try {
      store.finish(
          id,
          RunStatus.SOLVED,
          run.createdAt().plusSeconds(1),
          "0hard/0soft",
          mapper.writeValueAsString(List.of(assignments)),
          null);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
    return id;
  }

  private static TimetableRun run(UUID id, UUID dataset) {
    return new TimetableRun(
        id,
        dataset,
        RunStatus.SOLVING,
        OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
        null,
        60,
        0,
        0,
        null,
        null);
  }
}
