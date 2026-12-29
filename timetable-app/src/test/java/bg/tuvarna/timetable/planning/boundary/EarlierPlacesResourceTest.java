package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.commons.boundary.Tokens;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/**
 * After a corrected timetable is published, its public sheets give every moved class its earlier
 * place (F2, F10, F14, #894). A request without a token is an anonymous visitor (Q004).
 */
@QuarkusTest
@Tag("component")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class EarlierPlacesResourceTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject DatasetService datasets;
  @Inject ObjectMapper mapper;

  private UUID datasetId;

  /** Weekly classes with at least three start times and two rooms; the first has two groups. */
  private List<Lesson> weekly;

  private Lesson partTime;

  @BeforeEach
  void sample() {
    // Each test publishes in a dataset of its own.
    datasetId = datasets.importExport(Fixtures.sampleExport(), "earlier places").id();
    List<Lesson> all = service.assignments(solved(null)).orElseThrow().getLessons();
    weekly =
        all.stream()
            .filter(lesson -> !lesson.getCandidateTimeslots().getFirst().isDated())
            .filter(lesson -> lesson.getCandidateTimeslots().size() > 2)
            .filter(lesson -> lesson.getCandidateRooms().size() > 1)
            .sorted((a, b) -> Integer.compare(b.getGroups().size(), a.getGroups().size()))
            .limit(5)
            .toList();
    partTime =
        all.stream()
            .filter(lesson -> lesson.getCandidateTimeslots().getFirst().isDated())
            .findFirst()
            .orElseThrow();
    assertThat(weekly).hasSize(5);
  }

  @Test
  void every_moved_class_has_its_earlier_place_on_every_sheet_and_no_other_class() {
    Lesson otherTime = weekly.get(0);
    Lesson otherRoom = weekly.get(1);
    Lesson onlyPinned = weekly.get(2);
    Lesson added = weekly.get(3);
    Lesson same = weekly.get(4);
    int last = partTime.getCandidateTimeslots().size() - 1;
    UUID a =
        solved(
            null,
            at(otherTime, 0, 0),
            at(otherRoom, 1, 0),
            at(onlyPinned, 1, 0),
            at(same, 2, 0),
            at(partTime, 0, 0));
    UUID b =
        solved(
            null,
            at(otherTime, 2, 0),
            at(otherRoom, 1, 1),
            pinned(at(onlyPinned, 1, 0)),
            at(added, 0, 0),
            at(same, 2, 0),
            at(partTime, last, 0));
    service.publish(a);
    assertThat(earlier(given(), a)).isEmpty();

    service.publish(b);

    Map<String, Object> expected =
        Map.of(
            otherTime.getId(), place(otherTime, 0, 0),
            otherRoom.getId(), place(otherRoom, 1, 0),
            partTime.getId(), place(partTime, 0, 0));
    assertThat(slot(partTime, 0).date()).isNotNull().isNotEqualTo(slot(partTime, last).date());
    assertThat(earlier(given(), b)).isEqualTo(expected);
    assertThat(movedLines(b, a)).isEqualTo(expected);
    given().get(url(b)).then().body("replacedTimetableId", equalTo(a.toString()));
  }

  @Test
  void the_third_timetable_is_compared_with_the_second() {
    Lesson lesson = weekly.getFirst();
    UUID a = solved(null, at(lesson, 0, 0));
    UUID b = solved(null, at(lesson, 1, 0));
    UUID c = solved(null, at(lesson, 2, 0));

    List.of(a, b, c).forEach(service::publish);

    assertThat(earlier(given(), c)).isEqualTo(Map.of(lesson.getId(), place(lesson, 1, 0)));
  }

  @Test
  void a_re_solve_of_an_unpublished_draft_is_compared_with_the_published_timetable() {
    Lesson lesson = weekly.getFirst();
    UUID a = solved(null, at(lesson, 0, 0));
    UUID d = solved(null, at(lesson, 1, 0));
    UUID b = solved(d, at(lesson, 2, 0));
    service.publish(a);

    service.publish(b);

    assertThat(earlier(given(), b)).isEqualTo(Map.of(lesson.getId(), place(lesson, 0, 0)));
  }

  @Test
  void after_a_cancel_by_hand_nothing_has_an_earlier_place() {
    Lesson lesson = weekly.getFirst();
    UUID a = solved(null, at(lesson, 0, 0));
    UUID b = solved(null, at(lesson, 1, 0));
    service.publish(a);
    service.cancel(a);

    service.publish(b);

    given().get(url(b)).then().statusCode(200).body("$", not(hasKey("replacedTimetableId")));
    assertThat(earlier(given(), b)).isEmpty();
  }

  @Test
  void drafts_and_cancelled_timetables_have_no_earlier_place() {
    Lesson lesson = weekly.getFirst();
    UUID a = solved(null, at(lesson, 0, 0));
    UUID b = solved(null, at(lesson, 1, 0));
    service.publish(a);
    assertThat(earlier(staff(), b)).isEmpty();

    service.publish(b);
    assertThat(earlier(staff(), b)).hasSize(1);
    assertThat(earlier(staff(), a)).isEmpty();

    service.cancel(b);
    assertThat(earlier(staff(), b)).isEmpty();
  }

  @Test
  void a_visitor_still_reads_neither_the_replaced_timetable_nor_the_changes() {
    Lesson lesson = weekly.getFirst();
    UUID a = solved(null, at(lesson, 0, 0));
    UUID b = solved(null, at(lesson, 1, 0));
    service.publish(a);
    service.publish(b);

    for (String path : List.of("", "/sheets", "/room-sheets", "/changes")) {
      given().get(url(a) + path).then().statusCode(401);
    }
    given().get(url(b) + "/changes").then().statusCode(401);
    given().queryParam("against", a.toString()).get(url(b) + "/changes").then().statusCode(401);
  }

  @Test
  void the_html_export_does_not_change_with_the_earlier_places() {
    Lesson lesson = weekly.getFirst();
    UUID a = solved(null, at(lesson, 0, 0));
    UUID b = solved(null, at(lesson, 1, 0));
    service.publish(a);
    String before = staff().get(url(b) + "/export").then().statusCode(200).extract().asString();

    service.publish(b);

    assertThat(earlier(given(), b)).hasSize(1);
    assertThat(given().get(url(b) + "/export").then().statusCode(200).extract().asString())
        .contains(lesson.getSpec().subject())
        .isEqualTo(before);
  }

  // ------------------------------------------------------------------ helpers

  /**
   * The earlier places by class. Every entry of a class, on the sheets of groups and of rooms, has
   * the same one, or none of them has the field. Part-time classes are on no room sheet.
   */
  private static Map<String, Object> earlier(RequestSpecification reader, UUID id) {
    Map<String, Object> places = new HashMap<>();
    for (String path : List.of("/sheets", "/room-sheets")) {
      Map<String, List<Map<String, Object>>> classes =
          given()
              .spec(reader)
              .get(url(id) + path)
              .then()
              .statusCode(200)
              .extract()
              .jsonPath()
              .<Map<String, Object>>getList("entries.flatten()")
              .stream()
              .collect(Collectors.groupingBy(entry -> (String) entry.get("lessonId")));
      assertThat(classes).isNotEmpty();
      Map<String, Object> found = new HashMap<>();
      classes.forEach((lesson, entries) -> {
        if (entries.stream().anyMatch(entry -> entry.containsKey("earlier"))) {
          assertThat(entries).extracting(entry -> entry.get("earlier")).doesNotContainNull();
          assertThat(entries.stream().map(entry -> entry.get("earlier")).distinct()).hasSize(1);
          found.put(lesson, entries.getFirst().get("earlier"));
        }
      });
      if (path.equals("/room-sheets")) {
        assertThat(classes.keySet())
            .allSatisfy(lesson -> assertThat(found.get(lesson)).isEqualTo(places.get(lesson)));
      }
      places.putAll(found);
    }
    return places;
  }

  /** The earlier place of each moved line of the comparison that staff read. */
  private static Map<String, Object> movedLines(UUID id, UUID against) {
    return staff()
        .queryParam("against", against.toString())
        .get(url(id) + "/changes")
        .then()
        .statusCode(200)
        .extract()
        .jsonPath()
        .<Map<String, Object>>getList("lines")
        .stream()
        .filter(line -> "MOVED".equals(line.get("kind")))
        .collect(
            Collectors.toMap(line -> (String) line.get("lessonId"), line -> line.get("before")));
  }

  private static Timeslot slot(Lesson lesson, int index) {
    return lesson.getCandidateTimeslots().get(index);
  }

  /** The place as the server writes it. */
  private static Map<String, Object> place(Lesson lesson, int slot, int room) {
    Timeslot at = slot(lesson, slot);
    Map<String, Object> place = new HashMap<>();
    place.put("day", at.day().name());
    place.put("startHour", at.startHour());
    place.put("date", at.date() == null ? null : at.date().toString());
    place.put("room", lesson.getCandidateRooms().get(room).id());
    return place;
  }

  private static Assignment at(Lesson lesson, int slot, int room) {
    Timeslot at = slot(lesson, slot);
    return new Assignment(
        lesson.getId(),
        at.day(),
        at.startHour(),
        lesson.getCandidateRooms().get(room).id(),
        false,
        at.date());
  }

  private static Assignment pinned(Assignment assignment) {
    return new Assignment(
        assignment.lessonId(),
        assignment.day(),
        assignment.startHour(),
        assignment.roomId(),
        true,
        assignment.date());
  }

  private UUID solved(@Nullable UUID source, Assignment... assignments) {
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

  private static RequestSpecification staff() {
    return given().auth().oauth2(Tokens.of("maria", "staff"));
  }

  private static String url(UUID id) {
    return "/api/timetables/" + id;
  }
}
