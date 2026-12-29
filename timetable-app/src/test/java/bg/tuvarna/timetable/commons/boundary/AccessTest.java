package bg.tuvarna.timetable.commons.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;

import bg.tuvarna.timetable.commons.boundary.AccessTable.Row;
import bg.tuvarna.timetable.commons.boundary.AccessTable.Rule;
import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * Every endpoint of {@code docs/architecture/access.md} called with real bearer tokens as
 * anonymous, staff, admin and a login of another role, plus refused tokens and drafts that stay
 * hidden (F14, Q004).
 */
@QuarkusTest
@Tag("component")
class AccessTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject DatasetStore datasets;

  static Stream<Row> endpoints() {
    return AccessTable.read().rows().stream();
  }

  private static RequestSpecification as(Row row, @Nullable String token) {
    RequestSpecification request =
        CSV_OPERATIONS.contains(row.operation())
            ? given().contentType("text/csv; charset=UTF-8").body("")
            : given().contentType(ContentType.JSON).body("{}");
    return token == null ? request : request.auth().oauth2(token);
  }

  /**
   * Operations whose contract consumes CSV: a JSON body would be refused with 415 before the access
   * rule is checked, so they get a body of their own media type.
   */
  private static final Set<String> CSV_OPERATIONS = Set.of("importStudents");

  private static int call(Row row, String path, @Nullable String token) {
    return as(row, token).request(row.method(), path).then().extract().statusCode();
  }

  private static boolean hasId(Row row) {
    return row.path().contains("{");
  }

  /**
   * A public endpoint lets everybody in: 200 without an id; with an unknown id any answer of the
   * endpoint itself (404, or 400 for a key of another shape), never 401 or 403.
   */
  private static void publicAnswer(Row row, int status) {
    if (hasId(row)) {
      assertThat(status).as(row.toString()).isNotIn(401, 403);
    } else {
      assertThat(status).as(row.toString()).isEqualTo(200);
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("endpoints")
  void anonymous(Row row) {
    int status = call(row, row.withUnknownIds(), null);
    if (row.rule() == Rule.STAFF || (row.rule() == Rule.PUBLISHED && hasId(row))) {
      // For a published-only endpoint an unknown id answers like a draft: 401, never 404.
      assertThat(status).as(row.toString()).isEqualTo(401);
    } else {
      publicAnswer(row, status);
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("endpoints")
  void staff(Row row) {
    int status = call(row, row.withUnknownIds(), Tokens.of("maria", Roles.STAFF));
    assertThat(status).as(row.toString()).isNotIn(401, 403);
    if (row.rule() != Rule.STAFF && !hasId(row)) {
      assertThat(status).as(row.toString()).isEqualTo(200);
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("endpoints")
  void administrator(Row row) {
    int status = call(row, row.withUnknownIds(), Tokens.of("ivan", Roles.ADMIN));
    assertThat(status).as(row.toString()).isNotIn(401, 403);
    if (row.rule() != Rule.STAFF && !hasId(row)) {
      assertThat(status).as(row.toString()).isEqualTo(200);
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("endpoints")
  void a_login_without_a_role_of_ours(Row row) {
    int status = call(row, row.withUnknownIds(), Tokens.of("student", "student"));
    if (row.rule() == Rule.STAFF || (row.rule() == Rule.PUBLISHED && hasId(row))) {
      assertThat(status).as(row.toString()).isEqualTo(403);
    } else {
      publicAnswer(row, status);
    }
  }

  @ParameterizedTest(name = "{0}")
  @MethodSource("endpoints")
  void expired_badly_signed_and_foreign_tokens_are_refused(Row row) {
    for (String token :
        List.of(
            Tokens.expired("maria", Roles.STAFF),
            Tokens.badlySigned("maria", Roles.ADMIN),
            Tokens.forAnotherAudience("maria", Roles.STAFF),
            "not-a-token")) {
      assertThat(call(row, row.withUnknownIds(), token)).as(row.toString()).isEqualTo(401);
    }
  }

  @Test
  void without_login_only_published_timetables_are_visible() {
    UUID dataset = dataset();
    UUID published = solved(dataset);
    service.publish(published, "maria");
    UUID draft = solved(dataset);
    // Of another dataset: publishing it would cancel the published one of the same dataset.
    UUID cancelled = solved(dataset());
    service.publish(cancelled, "maria");
    service.cancel(cancelled, "maria");
    String base = "/api/timetables/";

    given().get(base + published).then().statusCode(200).body("publication", equalTo("PUBLISHED"));
    given()
        .queryParam("includeCancelled", true)
        .get(base)
        .then()
        .statusCode(200)
        .body("publication", everyItem(equalTo("PUBLISHED")))
        .body("id", hasItem(published.toString()))
        .body("id", not(hasItem(draft.toString())))
        .body("id", not(hasItem(cancelled.toString())));

    // A draft, a cancelled and an unknown timetable give the same answer: nothing tells it exists.
    UUID unknown = UUID.randomUUID();
    for (String part : List.of("", "/sheets", "/room-sheets", "/filters", "/export")) {
      String hidden =
          given().get(base + unknown + part).then().statusCode(401).extract().asString();
      for (UUID id : List.of(draft, cancelled)) {
        assertThat(given().get(base + id + part).then().statusCode(401).extract().asString())
            .as(part)
            .isEqualTo(hidden.replace(unknown.toString(), id.toString()));
      }
    }

    // Staff see the draft and the whole list.
    String staff = Tokens.of("maria", Roles.STAFF);
    given().auth().oauth2(staff).get(base + draft).then().statusCode(200);
    given()
        .auth()
        .oauth2(staff)
        .queryParam("includeCancelled", true)
        .get(base)
        .then()
        .body("id", hasItem(draft.toString()))
        .body("id", hasItem(cancelled.toString()));
    given().auth().oauth2(staff).get(base + unknown).then().statusCode(404);
  }

  @Test
  void publishing_records_the_user_of_the_token() {
    UUID id = solved(dataset());
    given()
        .auth()
        .oauth2(Tokens.of("ivan", Roles.ADMIN))
        .post("/api/timetables/" + id + "/publish")
        .then()
        .statusCode(200)
        .body("publishedBy", equalTo("ivan"));
  }

  private UUID dataset() {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "access",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
            List.of());
    datasets.save(info, "{\"teachers\":[]}");
    return info.id();
  }

  private UUID solved(UUID dataset) {
    UUID id = UUID.randomUUID();
    TimetableRun run =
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
            null);
    store.create(run);
    store.finish(id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", "[]", null);
    return id;
  }
}
