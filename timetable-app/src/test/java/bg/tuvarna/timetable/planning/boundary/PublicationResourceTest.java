package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Publishing and cancelling timetables through the API (F2, F14). */
@QuarkusTest
@Tag("component")
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class PublicationResourceTest {

  @Inject TimetableStore store;
  @Inject DatasetStore datasets;

  private UUID datasetId;

  @BeforeEach
  void dataset() {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "publication",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
            List.of());
    datasets.save(info, "{\"teachers\":[]}");
    datasetId = info.id();
  }

  @Test
  void a_solved_run_is_a_draft_and_publishing_records_who_and_when() {
    UUID id = solved();
    given().get(url(id)).then().statusCode(200).body("publication", equalTo("DRAFT"));

    given()
        .post(url(id) + "/publish")
        .then()
        .statusCode(200)
        .body("publication", equalTo("PUBLISHED"))
        .body("publishedBy", equalTo("maria"))
        .body("publishedAt", notNullValue())
        .body("cancelledAt", nullValue());

    given()
        .get(url(id))
        .then()
        .body("publication", equalTo("PUBLISHED"))
        .body("publishedBy", equalTo("maria"));
  }

  @Test
  void a_cancelled_timetable_disappears_from_the_list_but_is_kept() {
    UUID id = solved();
    given().post(url(id) + "/publish").then().statusCode(200);

    given()
        .post(url(id) + "/cancel")
        .then()
        .statusCode(200)
        .body("publication", equalTo("CANCELLED"))
        .body("cancelledBy", equalTo("maria"))
        .body("cancelledAt", notNullValue())
        .body("publishedAt", notNullValue());

    given().get("/api/timetables").then().statusCode(200).body("id", not(hasItem(id.toString())));
    given()
        .queryParam("includeCancelled", true)
        .get("/api/timetables")
        .then()
        .statusCode(200)
        .body("id", hasItem(id.toString()));
    given().get(url(id)).then().statusCode(200).body("publication", equalTo("CANCELLED"));
    given().get(url(id) + "/sheets").then().statusCode(200);
  }

  @Test
  void wrong_steps_are_409_and_change_nothing() {
    UUID draft = solved();
    given()
        .post(url(draft) + "/cancel")
        .then()
        .statusCode(409)
        .body("status", equalTo(409))
        .body("detail", containsString("чернова"));

    given().post(url(draft) + "/publish").then().statusCode(200);
    given().post(url(draft) + "/publish").then().statusCode(409);

    given().post(url(draft) + "/cancel").then().statusCode(200);
    given().post(url(draft) + "/cancel").then().statusCode(409);
    given().post(url(draft) + "/publish").then().statusCode(409);
    given().get(url(draft)).then().body("publication", equalTo("CANCELLED"));
  }

  @Test
  void a_run_that_is_still_solving_or_has_failed_cannot_be_published() {
    UUID solving = UUID.randomUUID();
    store.create(run(solving));
    UUID failed = UUID.randomUUID();
    store.create(run(failed));
    store.finish(failed, RunStatus.FAILED, OffsetDateTime.now(ZoneOffset.UTC), null, null, "boom");

    for (UUID id : List.of(solving, failed)) {
      given()
          .post(url(id) + "/publish")
          .then()
          .statusCode(409)
          .body("detail", containsString("не е завършен успешно"));
      given().post(url(id) + "/cancel").then().statusCode(409);
      given().get(url(id)).then().body("publication", nullValue());
    }
  }

  @Test
  void publishing_cancels_the_older_published_timetable_of_the_same_dataset() {
    UUID older = solved();
    UUID newer = solved();
    given().post(url(older) + "/publish").then().statusCode(200);

    given().post(url(newer) + "/publish").then().statusCode(200);

    given()
        .get(url(older))
        .then()
        .body("publication", equalTo("CANCELLED"))
        .body("cancelledBy", equalTo("maria"));
    given().get(url(newer)).then().body("publication", equalTo("PUBLISHED"));
  }

  @Test
  void unknown_timetables_are_404() {
    UUID unknown = UUID.randomUUID();
    given().post(url(unknown) + "/publish").then().statusCode(404);
    given().post(url(unknown) + "/cancel").then().statusCode(404);
  }

  private UUID solved() {
    UUID id = UUID.randomUUID();
    TimetableRun run = run(id);
    store.create(run);
    store.finish(id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", "[]", null);
    return id;
  }

  private TimetableRun run(UUID id) {
    return new TimetableRun(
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
  }

  private static String url(UUID id) {
    return "/api/timetables/" + id;
  }
}
