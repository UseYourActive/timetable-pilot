package bg.tuvarna.timetable.it;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThan;

import io.restassured.RestAssured;
import io.restassured.http.ContentType;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.ImageFromDockerfile;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Black-box test of what ships: the packaged service in its container image, next to Postgres.
 * Imports the sample export, generates a timetable and reads it back. Two instances of the export
 * service run next to it (ADR 0009) and store the HTML file once, without any call from the server.
 */
@Testcontainers
class TimetableServiceIT {

  private static final Network NETWORK = Network.newNetwork();
  private static final Path APP_DIR = Path.of(System.getProperty("app.dir"));
  private static final Path EXPORT_DIR = Path.of(System.getProperty("export.dir"));
  private static final Path DATASET = Path.of(System.getProperty("dataset.file"));

  @Container
  private static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer("postgres:17-alpine")
          .withNetwork(NETWORK)
          .withNetworkAliases("db")
          .withDatabaseName("timetable")
          .withUsername("timetable")
          .withPassword("timetable");

  @Container
  private static final GenericContainer<?> APP =
      new GenericContainer<>(
              new ImageFromDockerfile("timetable-app-it", false)
                  .withFileFromPath("quarkus-app", APP_DIR)
                  .withFileFromPath(
                      "Dockerfile", APP_DIR.resolve("../../src/main/docker/Dockerfile.jvm")))
          .withNetwork(NETWORK)
          .withNetworkAliases("app")
          .dependsOn(POSTGRES)
          .withEnv("QUARKUS_DATASOURCE_JDBC_URL", "jdbc:postgresql://db:5432/timetable")
          .withEnv("QUARKUS_DATASOURCE_USERNAME", "timetable")
          .withEnv("QUARKUS_DATASOURCE_PASSWORD", "timetable")
          .withExposedPorts(8080)
          .waitingFor(Wait.forHttp("/q/health/ready").forStatusCode(200))
          .withStartupTimeout(Duration.ofMinutes(3));

  @Container private static final GenericContainer<?> EXPORT_1 = exportService();
  @Container private static final GenericContainer<?> EXPORT_2 = exportService();

  /** One instance of the export service; it reads the server's database and REST API. */
  private static GenericContainer<?> exportService() {
    return new GenericContainer<>(
            new ImageFromDockerfile("timetable-export-it", false)
                .withFileFromPath("quarkus-app", EXPORT_DIR)
                .withFileFromPath(
                    "Dockerfile", EXPORT_DIR.resolve("../../src/main/docker/Dockerfile.jvm")))
        .withNetwork(NETWORK)
        .dependsOn(APP)
        .withEnv("QUARKUS_DATASOURCE_JDBC_URL", "jdbc:postgresql://db:5432/timetable")
        .withEnv("QUARKUS_DATASOURCE_USERNAME", "timetable")
        .withEnv("QUARKUS_DATASOURCE_PASSWORD", "timetable")
        .withEnv("QUARKUS_REST_CLIENT_SERVER_URL", "http://app:8080")
        .withEnv("TIMETABLE_EXPORT_POLL_INTERVAL", "1s")
        .withExposedPorts(8080)
        .waitingFor(Wait.forHttp("/q/health/ready").forStatusCode(200))
        .withStartupTimeout(Duration.ofMinutes(3));
  }

  @BeforeAll
  static void restAssured() {
    RestAssured.baseURI = "http://" + APP.getHost();
    RestAssured.port = APP.getMappedPort(8080);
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
