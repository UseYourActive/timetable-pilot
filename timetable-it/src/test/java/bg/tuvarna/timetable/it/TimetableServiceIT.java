package bg.tuvarna.timetable.it;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThan;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.restassured.RestAssured;
import io.restassured.builder.RequestSpecBuilder;
import io.restassured.http.ContentType;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Black-box test of what ships: the packaged service in its container image, next to Postgres.
 * Imports the sample export, generates a timetable and reads it back. Two instances of the export
 * service run next to it (ADR 0009) and store the HTML file once, without any call from the server.
 * Keycloak runs the production realm (#26); only the secret of the client timetable-export is fixed
 * here. The export service and this test both log in as that client, whose tokens carry the role
 * staff. Containers that do not depend on each other start at the same time.
 */
@Testcontainers(parallel = true)
class TimetableServiceIT {

  private static final Network NETWORK = Network.newNetwork();
  private static final Path APP_DIR = Path.of(System.getProperty("app.dir"));
  private static final Path EXPORT_DIR = Path.of(System.getProperty("export.dir"));
  private static final Path DATASET = Path.of(System.getProperty("dataset.file"));
  private static final Path REALM = Path.of(System.getProperty("realm.file"));
  private static final String REALM_URL = "http://keycloak:8080/realms/timetable";
  private static final String EXPORT_SECRET = "it-export-secret";

  @Container
  private static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer("postgres:17-alpine")
          .withNetwork(NETWORK)
          .withNetworkAliases("db")
          .withDatabaseName("timetable")
          .withUsername("timetable")
          .withPassword("timetable");

  @Container
  private static final GenericContainer<?> KEYCLOAK =
      new GenericContainer<>("quay.io/keycloak/keycloak:26.8.4")
          .withNetwork(NETWORK)
          .withNetworkAliases("keycloak")
          .withCommand("start-dev", "--import-realm")
          // Every token names this issuer, also those this test fetches through the mapped port.
          .withEnv("KC_HOSTNAME", "http://keycloak:8080")
          // The quick compiler alone: the same start with half the processor time (#432).
          .withEnv("JAVA_OPTS_APPEND", "-XX:TieredStopAtLevel=1")
          .withCopyToContainer(
              Transferable.of(realmWithExportSecret()),
              "/opt/keycloak/data/import/timetable-realm.json")
          .withExposedPorts(8080)
          .waitingFor(
              Wait.forHttp("/realms/timetable/.well-known/openid-configuration").forStatusCode(200))
          .withStartupTimeout(Duration.ofMinutes(3));

  @Container
  private static final GenericContainer<?> APP =
      new GenericContainer<>(image("timetable-app-it", APP_DIR))
          .withNetwork(NETWORK)
          .withNetworkAliases("app")
          .dependsOn(POSTGRES, KEYCLOAK)
          .withEnv("QUARKUS_DATASOURCE_JDBC_URL", "jdbc:postgresql://db:5432/timetable")
          .withEnv("QUARKUS_DATASOURCE_USERNAME", "timetable")
          .withEnv("QUARKUS_DATASOURCE_PASSWORD", "timetable")
          .withEnv("QUARKUS_OIDC_AUTH_SERVER_URL", REALM_URL)
          .withExposedPorts(8080)
          .waitingFor(Wait.forHttp("/q/health/ready").forStatusCode(200))
          .withStartupTimeout(Duration.ofMinutes(3));

  @Container private static final GenericContainer<?> EXPORT_1 = exportService();
  @Container private static final GenericContainer<?> EXPORT_2 = exportService();

  /**
   * Builds the image of a packaged service from its Dockerfile, as compose.yaml does. The Docker
   * command builds with BuildKit and shares its layers with Compose; the builder behind the Docker
   * API, which Testcontainers uses, took 20 to 30 s for the same image (#432).
   */
  private static String image(String name, Path quarkusApp) {
    Path target = quarkusApp.toAbsolutePath().getParent();
    Path dockerfile = target.resolveSibling("src/main/docker/Dockerfile.jvm");
    try {
      Process build =
          new ProcessBuilder(
                  Executables.find("docker").toString(),
                  "build",
                  "-t",
                  name,
                  "-f",
                  dockerfile.toString(),
                  target.toString())
              .redirectErrorStream(true)
              .start();
      String log = new String(build.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
      if (build.waitFor() != 0) {
        throw new IllegalStateException("docker build of " + name + " failed:\n" + log);
      }
      return name + ":latest";
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("docker build of " + name + " was interrupted", e);
    }
  }

  /** One instance of the export service; it reads the server's database and REST API. */
  private static GenericContainer<?> exportService() {
    return new GenericContainer<>(image("timetable-export-it", EXPORT_DIR))
        .withNetwork(NETWORK)
        .dependsOn(APP)
        .withEnv("QUARKUS_DATASOURCE_JDBC_URL", "jdbc:postgresql://db:5432/timetable")
        .withEnv("QUARKUS_DATASOURCE_USERNAME", "timetable")
        .withEnv("QUARKUS_DATASOURCE_PASSWORD", "timetable")
        .withEnv("QUARKUS_REST_CLIENT_SERVER_URL", "http://app:8080")
        .withEnv("QUARKUS_OIDC_CLIENT_AUTH_SERVER_URL", REALM_URL)
        .withEnv("QUARKUS_OIDC_CLIENT_CREDENTIALS_SECRET", EXPORT_SECRET)
        .withEnv("TIMETABLE_EXPORT_POLL_INTERVAL", "1s")
        .withExposedPorts(8080)
        .waitingFor(Wait.forHttp("/q/health/ready").forStatusCode(200))
        .withStartupTimeout(Duration.ofMinutes(3));
  }

  /** The production realm with a known secret for the client timetable-export. */
  private static byte[] realmWithExportSecret() {
    try {
      ObjectMapper json = new ObjectMapper();
      ObjectNode realm = (ObjectNode) json.readTree(REALM.toFile());
      realm
          .withArray("clients")
          .forEach(client -> {
            if ("timetable-export".equals(client.path("clientId").asText())) {
              ((ObjectNode) client).put("secret", EXPORT_SECRET);
            }
          });
      return json.writeValueAsBytes(realm);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** A staff token: the service account of timetable-export, issued by the realm. */
  private static String staffToken() {
    return given()
        .baseUri("http://" + KEYCLOAK.getHost())
        .port(KEYCLOAK.getMappedPort(8080))
        .formParam("grant_type", "client_credentials")
        .formParam("client_id", "timetable-export")
        .formParam("client_secret", EXPORT_SECRET)
        .post("/realms/timetable/protocol/openid-connect/token")
        .then()
        .statusCode(200)
        .extract()
        .path("access_token");
  }

  @BeforeAll
  static void restAssured() {
    RestAssured.baseURI = "http://" + APP.getHost();
    RestAssured.port = APP.getMappedPort(8080);
    String token = staffToken();
    RestAssured.requestSpecification =
        new RequestSpecBuilder().addHeader("Authorization", "Bearer " + token).build();
  }

  @Test
  void input_data_needs_a_token_of_the_realm() throws Exception {
    given().get("/api/datasets").then().statusCode(200);
    // Without the token of the realm: no default request specification, plain HTTP.
    HttpResponse<String> anonymous =
        HttpClient.newHttpClient()
            .send(
                HttpRequest.newBuilder(
                        URI.create(RestAssured.baseURI + ":" + RestAssured.port + "/api/datasets"))
                    .build(),
                HttpResponse.BodyHandlers.ofString());
    assertThat(anonymous.statusCode()).isEqualTo(401);
  }

  @Test
  void import_generate_view_and_export() throws Exception {
    String datasetId =
        given()
            .contentType(ContentType.JSON)
            .body(Files.readAllBytes(DATASET))
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .body("teachers", equalTo(27))
            .extract()
            .path("id");

    String timetableId =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 10))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");

    String status = "SOLVING";
    for (int i = 0; i < 90 && "SOLVING".equals(status); i++) {
      Thread.sleep(1000);
      status = given().get("/api/timetables/" + timetableId).then().extract().path("status");
    }
    assertThat(status).isEqualTo("SOLVED");

    given()
        .get("/api/timetables/" + timetableId + "/sheets")
        .then()
        .statusCode(200)
        .body("size()", greaterThan(10));
    given().get("/api/timetables/" + timetableId + "/violations").then().statusCode(200);
    given()
        .get("/api/timetables/" + timetableId + "/export")
        .then()
        .statusCode(200)
        .body(containsString("РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ"));

    // The export service picked up the planning-finished event on its own, with two instances.
    UUID id = UUID.fromString(timetableId);
    long files = 0;
    for (int i = 0; i < 60 && files == 0; i++) {
      Thread.sleep(1000);
      files =
          count("select count(*) from export_file where timetable_id = ? and format = 'html'", id);
    }
    assertThat(files).isEqualTo(1);
    assertThat(count("select count(*) from export_file where timetable_id = ?", id)).isEqualTo(1);
    assertThat(
            count(
                "select count(*) from outbox_event where timetable_id = ? and state = 'HANDLED'",
                id))
        .isEqualTo(1);
    String stored = storedHtml(id);
    assertThat(stored).contains("РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ");
    String served = given().get("/api/timetables/" + timetableId + "/export").asString();
    assertThat(served).isEqualTo(stored);

    a_move_reaches_the_export_and_the_calendars(id, stored);
  }

  /** Moves a class by hand and follows it into the HTML file and the calendars (#533). */
  private static void a_move_reaches_the_export_and_the_calendars(UUID id, String oldHtml)
      throws Exception {
    String url = "/api/timetables/" + id;
    Move move = possibleMove(url);
    Map<String, String> before = calendars(id, move.lessonId());
    assertThat(before.keySet())
        .anyMatch(key -> key.startsWith("group-"))
        .contains("teacher-" + move.teacherId());

    assertThat(send(url, move, false)).isEqualTo(200);

    // At once, whether the export service has run or not.
    String live = given().get(url + "/export").then().statusCode(200).extract().asString();
    assertThat(live).isNotEqualTo(oldHtml);
    assertThat(count("select count(*) from outbox_event where timetable_id = ?", id)).isEqualTo(2);

    long handled = 0;
    for (int i = 0; i < 60 && handled < 2; i++) {
      Thread.sleep(1000);
      handled =
          count(
              "select count(*) from outbox_event where timetable_id = ? and state = 'HANDLED'", id);
    }
    assertThat(handled).isEqualTo(2);
    assertThat(storedHtml(id)).isEqualTo(live);
    assertThat(given().get(url + "/export").asString()).isEqualTo(live);

    Map<String, String> after = calendars(id, move.lessonId());
    assertThat(after.keySet()).isEqualTo(before.keySet());
    String start = "T" + move.start().replace(":", "") + "00";
    for (String key : after.keySet()) {
      Map<String, String> oldEvents = events(before.get(key), move.lessonId());
      Map<String, String> newEvents = events(after.get(key), move.lessonId());
      assertThat(newEvents.keySet()).as(key).isNotEmpty().isEqualTo(oldEvents.keySet());
      assertThat(oldEvents.values())
          .as(key)
          .noneMatch(event -> event.contains(start) || event.contains("LOCATION:" + move.room()));
      assertThat(newEvents.values())
          .as(key)
          .allMatch(event ->
              event.lines().anyMatch(l -> l.startsWith("DTSTART") && l.endsWith(start))
                  && event.contains("LOCATION:" + move.room()));
    }

    // Subscribers read the published timetable at the address they already have.
    given().post(url + "/publish").then().statusCode(200);
    String key = "teacher-" + move.teacherId();
    assertThat(given().get("/api/calendars/" + key).then().statusCode(200).extract().asString())
        .isEqualTo(after.get(key));

    changed_dates_reach_the_published_calendars(id, key);
  }

  /** Changes the academic calendar and the term start and reads the published calendar (#543). */
  private static void changed_dates_reach_the_published_calendars(UUID id, String key)
      throws Exception {
    // Without holidays every teaching week counts, before and after the term start moves.
    put("/api/non-teaching-days", List.of());
    awaitHandledEvents(id, 3);
    Map<String, LocalDate> all = publishedDates(key);
    assertThat(all).hasSizeGreaterThan(1);

    LocalDate free = all.values().iterator().next();
    put(
        "/api/non-teaching-days",
        List.of(Map.of("name", "Ректорски ден", "firstDay", free.toString())));
    awaitHandledEvents(id, 4);
    Map<String, LocalDate> withoutTheDay = new TreeMap<>(all);
    withoutTheDay.values().removeIf(free::equals);
    assertThat(publishedDates(key)).isEqualTo(withoutTheDay);

    put("/api/non-teaching-days", List.of());
    awaitHandledEvents(id, 5);
    String termStart = given().get("/api/settings").path("termStartDate");
    Map<String, String> moved =
        Map.of("termStartDate", LocalDate.parse(termStart).plusWeeks(1).toString());
    put("/api/settings", moved);
    awaitHandledEvents(id, 6);
    Map<String, LocalDate> aWeekLater = new TreeMap<>(all);
    // The UID of a part-time class ends with its own date, which does not follow the term start.
    aWeekLater.replaceAll((uid, date) -> uid.contains("/w") ? date.plusWeeks(1) : date);
    assertThat(aWeekLater).isNotEqualTo(all);
    assertThat(publishedDates(key)).isEqualTo(aWeekLater);

    put("/api/settings", moved);
    assertThat(count("select count(*) from outbox_event where timetable_id = ?", id)).isEqualTo(6);
  }

  private static void put(String path, Object body) {
    given().contentType(ContentType.JSON).body(body).put(path).then().statusCode(200);
  }

  /** Waits until the run has exactly this many events and the export service has handled them. */
  private static void awaitHandledEvents(UUID id, long expected) throws Exception {
    assertThat(count("select count(*) from outbox_event where timetable_id = ?", id))
        .isEqualTo(expected);
    long handled = 0;
    for (int i = 0; i < 60 && handled < expected; i++) {
      Thread.sleep(1000);
      handled =
          count(
              "select count(*) from outbox_event where timetable_id = ? and state = 'HANDLED'", id);
    }
    assertThat(handled).isEqualTo(expected);
  }

  /** The date of every event at the subscription address, by UID. */
  private static Map<String, LocalDate> publishedDates(String key) {
    String ics = given().get("/api/calendars/" + key).then().statusCode(200).extract().asString();
    Map<String, LocalDate> dates = new TreeMap<>();
    String[] parts = ics.replaceAll("\\r?\\n[ \\t]", "").split("BEGIN:VEVENT");
    for (String event : List.of(parts).subList(1, parts.length)) {
      String start = line(event, "DTSTART");
      String day = start.substring(start.lastIndexOf(':') + 1, start.lastIndexOf('T'));
      dates.put(line(event, "UID:"), LocalDate.parse(day, DateTimeFormatter.BASIC_ISO_DATE));
    }
    return dates;
  }

  private static String line(String event, String name) {
    return event.lines().filter(line -> line.startsWith(name)).findFirst().orElseThrow();
  }

  /** A weekly class with another start hour on its day and another room that the server accepts. */
  private record Move(
      String lessonId, String teacherId, String day, int startHour, String start, String room) {}

  private static Move possibleMove(String url) {
    List<Map<String, Object>> entries =
        given().get(url + "/sheets").jsonPath().getList("entries.flatten()");
    List<Map<String, Object>> hours = given().get("/api/time-grid").jsonPath().getList("hours");
    List<String> rooms = given().get("/api/rooms").jsonPath().getList("id");
    for (Map<String, Object> entry : entries) {
      if (entry.get("date") != null) {
        continue;
      }
      for (Map<String, Object> hour : hours) {
        Move time =
            new Move(
                (String) entry.get("lessonId"),
                (String) entry.get("teacherId"),
                (String) entry.get("day"),
                (int) hour.get("index"),
                (String) hour.get("start"),
                (String) entry.get("room"));
        if (hour.get("index").equals(entry.get("startHour")) || send(url, time, true) != 200) {
          continue;
        }
        for (String room : rooms) {
          Move move =
              new Move(
                  time.lessonId(),
                  time.teacherId(),
                  time.day(),
                  time.startHour(),
                  time.start(),
                  room);
          if (!room.equals(entry.get("room")) && send(url, move, true) == 200) {
            return move;
          }
        }
        break; // this class fits one room only
      }
    }
    throw new AssertionError("no class can be moved to another hour and room");
  }

  /** Sends the move at version 0, as a preview or to be saved; the status of the answer. */
  private static int send(String url, Move move, boolean preview) {
    return given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "lessonId", move.lessonId(),
                "day", move.day(),
                "startHour", move.startHour(),
                "roomId", move.room(),
                "version", 0,
                "preview", preview))
        .post(url + "/moves")
        .statusCode();
  }

  /** The stored calendars of a run that have events of the class, by key. */
  private static Map<String, String> calendars(UUID id, String lessonId) throws Exception {
    Map<String, String> files = new TreeMap<>();
    try (Connection c = db();
        PreparedStatement st =
            c.prepareStatement(
                "select calendar_key, content from calendar_file where timetable_id = ?")) {
      st.setObject(1, id);
      try (ResultSet rs = st.executeQuery()) {
        while (rs.next()) {
          if (!events(rs.getString(2), lessonId).isEmpty()) {
            files.put(rs.getString(1), rs.getString(2));
          }
        }
      }
    }
    return files;
  }

  /** The events of one class in a calendar, by UID; folded lines are joined (RFC 5545). */
  private static Map<String, String> events(String ics, String lessonId) {
    Map<String, String> events = new TreeMap<>();
    String[] parts = ics.replaceAll("\\r?\\n[ \\t]", "").split("BEGIN:VEVENT");
    for (String event : parts) {
      event
          .lines()
          .filter(line -> line.startsWith("UID:" + lessonId + "/"))
          .findFirst()
          .ifPresent(uid -> events.put(uid, event));
    }
    return events;
  }

  private static Connection db() throws Exception {
    return DriverManager.getConnection(
        POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
  }

  private static long count(String sql, UUID timetableId) throws Exception {
    try (Connection c = db();
        PreparedStatement st = c.prepareStatement(sql)) {
      st.setObject(1, timetableId);
      try (ResultSet rs = st.executeQuery()) {
        rs.next();
        return rs.getLong(1);
      }
    }
  }

  private static String storedHtml(UUID timetableId) throws Exception {
    try (Connection c = db();
        PreparedStatement st =
            c.prepareStatement(
                "select content from export_file where timetable_id = ? and format = 'html'")) {
      st.setObject(1, timetableId);
      try (ResultSet rs = st.executeQuery()) {
        rs.next();
        return rs.getString(1);
      }
    }
  }

  @Test
  void contract_and_health_are_served() {
    given().get("/q/health/ready").then().statusCode(200).body("status", equalTo("UP"));
    given().get("/q/openapi").then().statusCode(200).body(containsString("Timetable pilot API"));
    given().get("/api/rooms").then().statusCode(200).body("size()", greaterThan(20));
  }
}
