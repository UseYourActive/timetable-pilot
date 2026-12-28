package bg.tuvarna.timetable.requests.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.quarkus.test.junit.QuarkusTest;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The request number at the entrance of the authentication service (ticket #314). */
@QuarkusTest
@Tag("component")
class RequestNumberFilterTest {

  @Test
  void missing_valid_and_invalid_numbers() {
    String created =
        given().get("/q/health/live").then().statusCode(200).extract().header(RequestNumber.HEADER);
    String kept =
        given()
            .header(RequestNumber.HEADER, "export-check-0001")
            .get("/q/health/live")
            .then()
            .extract()
            .header(RequestNumber.HEADER);
    String replaced =
        given()
            .header(RequestNumber.HEADER, "bad number")
            .get("/q/health/live")
            .then()
            .extract()
            .header(RequestNumber.HEADER);

    assertThat(created).hasSize(36);
    assertThat(kept).isEqualTo("export-check-0001");
    assertThat(replaced).hasSize(36).isNotEqualTo("bad number");
  }
}
