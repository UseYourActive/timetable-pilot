package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;

import bg.tuvarna.timetable.Fixtures;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import java.io.IOException;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** The exams proposed from an imported dataset, and their way into a session (ticket #883). */
@QuarkusTest
@Tag("component")
class ExamProposalResourceTest {

  private static final ObjectMapper JSON = new ObjectMapper();

  private static String sample() {
    return given()
        .contentType(ContentType.JSON)
        .body(Fixtures.sampleJson())
        .post("/api/datasets")
        .then()
        .statusCode(201)
        .extract()
        .path("id");
  }

  private static String path(Object dataset) {
    return "/api/datasets/" + dataset + "/exam-proposal";
  }

  private static String proposal(String dataset, String semester) {
    return given()
        .queryParam("semester", semester)
        .get(path(dataset))
        .then()
        .statusCode(200)
        .extract()
        .asString();
  }

  private static String sessions() {
    return given().get("/api/exam-sessions").then().statusCode(200).extract().asString();
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_proposal_of_the_sample_becomes_a_session_unchanged() throws IOException {
    String dataset = sample();
    String before = sessions();

    String answer = proposal(dataset, "ZIMEN");

    assertThat(proposal(dataset, "ZIMEN")).isEqualTo(answer);
    assertThat(sessions()).as("nothing is stored").isEqualTo(before);
    JsonNode body = JSON.readTree(answer);
    assertThat(body.path("semester").asText()).isEqualTo("ZIMEN");
    assertThat(body.path("academicYear").asInt()).isEqualTo(2026);
    assertThat(body.path("exams")).hasSize(104);
    for (JsonNode exam : body.path("exams")) {
      assertThat(exam.fieldNames())
          .toIterable()
          .containsExactlyInAnyOrder("id", "discipline", "groups", "examiners", "students");
      assertThat(exam.path("students").asInt()).isEqualTo(30);
      assertThat(exam.path("groups")).hasSize(1);
      assertThat(exam.path("groups").get(0).fieldNames())
          .toIterable()
          .containsExactlyInAnyOrder("specialty", "course", "language", "group");
    }

    ObjectNode session = JSON.createObjectNode();
    session
        .putObject("session")
        .put("kind", "REGULAR")
        .put("studyForm", "FULL_TIME")
        .put("firstDay", "2027-01-11")
        .put("lastDay", "2027-01-30");
    session.set("exams", body.path("exams"));
    given()
        .contentType(ContentType.JSON)
        .body(session.toString())
        .post("/api/exam-sessions")
        .then()
        .statusCode(201)
        .body("exams", equalTo(104));
  }

  @Test
  @TestSecurity(user = "ivan", roles = "admin")
  void a_semester_without_lectures_is_an_empty_proposal_without_a_year() throws IOException {
    JsonNode body = JSON.readTree(proposal(sample(), "LETEN"));

    assertThat(body).isEqualTo(JSON.readTree("{\"semester\":\"LETEN\",\"exams\":[]}"));
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_missing_semester_is_400_with_the_reason() {
    given()
        .get(path(UUID.randomUUID()))
        .then()
        .statusCode(400)
        .body("detail", equalTo("Грешно поле semester: липсва задължително поле."));
  }

  /** The server reads an empty parameter as a missing one, and a space as a value. */
  @ParameterizedTest
  @CsvSource(
      delimiter = '|',
      value = {
        "''|Грешно поле semester: липсва задължително поле.",
        "' '|Липсва semester: изберете ZIMEN или LETEN."
      })
  @TestSecurity(user = "maria", roles = "staff")
  void a_blank_semester_is_400_as_a_missing_one(String semester, String reason) {
    given()
        .queryParam("semester", semester)
        .get(path(UUID.randomUUID()))
        .then()
        .statusCode(400)
        .body("detail", equalTo(reason));
  }

  @ParameterizedTest
  @ValueSource(strings = {"zimen", "SUMMER"})
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_semester_is_400_with_the_reason(String semester) {
    given()
        .queryParam("semester", semester)
        .get(path(UUID.randomUUID()))
        .then()
        .statusCode(400)
        .body("detail", equalTo("Непознат semester „" + semester + "“: изберете ZIMEN или LETEN."));
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_dataset_is_404() {
    UUID unknown = UUID.randomUUID();
    given()
        .queryParam("semester", "ZIMEN")
        .get(path(unknown))
        .then()
        .statusCode(404)
        .body("detail", equalTo("Няма импортирани данни " + unknown));
  }

  @Test
  void without_a_login_it_is_401() {
    given().queryParam("semester", "ZIMEN").get(path(UUID.randomUUID())).then().statusCode(401);
  }

  @Test
  @TestSecurity(user = "student", roles = "student")
  void without_a_staff_role_it_is_403() {
    given().queryParam("semester", "ZIMEN").get(path(UUID.randomUUID())).then().statusCode(403);
  }
}
