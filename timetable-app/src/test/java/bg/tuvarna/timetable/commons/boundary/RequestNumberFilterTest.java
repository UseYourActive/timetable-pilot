package bg.tuvarna.timetable.commons.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.matchesPattern;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The request number at the entrance of the server (ticket #314). */
@QuarkusTest
@Tag("component")
class RequestNumberFilterTest {

  private static final String UUID_FORMAT =
      "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

  @Test
  void a_request_without_a_number_gets_a_new_one_back() {
    String first =
        given()
            .get("/q/health/ready")
            .then()
            .statusCode(200)
            .extract()
            .header(RequestNumber.HEADER);
    String second = given().get("/q/health/ready").then().extract().header(RequestNumber.HEADER);

    assertThat(first).matches(UUID_FORMAT);
    assertThat(second).matches(UUID_FORMAT).isNotEqualTo(first);
  }

  @Test
  void a_valid_number_of_the_caller_is_kept_and_returned() {
    String sent = UUID.randomUUID().toString();
    given()
        .header(RequestNumber.HEADER, sent)
        .get("/q/health/ready")
        .then()
        .statusCode(200)
        .header(RequestNumber.HEADER, sent);
    given()
        .header(RequestNumber.HEADER, "export_2026.12-28")
        .get("/q/health/ready")
        .then()
        .header(RequestNumber.HEADER, "export_2026.12-28");
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "short",
        "a number with spaces",
        "x\"}{\"level\":\"ERROR",
        "<script>alert(1)</script>",
        "ünïcode-number",
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      })
  void an_unsafe_number_is_replaced_by_a_new_one(String sent) {
    String answered =
        given()
            .header(RequestNumber.HEADER, sent)
            .get("/q/health/ready")
            .then()
            .statusCode(200)
            .extract()
            .header(RequestNumber.HEADER);

    assertThat(answered).isNotEqualTo(sent).matches(UUID_FORMAT);
  }

  @Test
  void an_answer_401_without_a_token_carries_the_number() {
    given()
        .header(RequestNumber.HEADER, "unauthenticated-1")
        .get("/api/datasets")
        .then()
        .statusCode(401)
        .header(RequestNumber.HEADER, "unauthenticated-1");
  }

  @Test
  void an_answer_404_of_an_unknown_address_carries_a_number() {
    given()
        .get("/api/no-such-thing")
        .then()
        .statusCode(404)
        .header(RequestNumber.HEADER, matchesPattern(UUID_FORMAT));
  }

  @Test
  @TestSecurity(user = "eva", roles = "student")
  void an_answer_403_carries_the_number() {
    given()
        .header(RequestNumber.HEADER, "forbidden-0001")
        .get("/api/datasets")
        .then()
        .statusCode(403)
        .header(RequestNumber.HEADER, "forbidden-0001");
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_problem_answer_400_and_404_carries_the_number() {
    given()
        .header(RequestNumber.HEADER, "bad-request-0001")
        .contentType(ContentType.JSON)
        .body("{not json")
        .post("/api/datasets")
        .then()
        .statusCode(400)
        .header(RequestNumber.HEADER, "bad-request-0001");
    given()
        .header(RequestNumber.HEADER, "not-found-0001")
        .get("/api/datasets/" + UUID.randomUUID())
        .then()
        .statusCode(404)
        .header(RequestNumber.HEADER, "not-found-0001");
  }
}
