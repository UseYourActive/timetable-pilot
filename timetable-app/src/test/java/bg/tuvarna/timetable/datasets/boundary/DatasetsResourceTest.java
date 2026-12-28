package bg.tuvarna.timetable.datasets.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.startsWith;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PkTeacher;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ExtractableResponse;
import io.restassured.response.Response;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Import: upload the perfokarta JSON (spec "UI": Import). */
@QuarkusTest
@Tag("component")
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class DatasetsResourceTest {

  @Test
  void imports_the_sample_export() {
    String id =
        given()
            .contentType(ContentType.JSON)
            .queryParam("name", "ai-sit")
            .body(Fixtures.sampleJson())
            .when()
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .body("name", equalTo("ai-sit"))
            .body("teachers", equalTo(27))
            .body("perfokartas", equalTo(49))
            .body("rows", equalTo(646))
            .body("fullTimeRows", equalTo(605))
            .body("partTimeRows", equalTo(41))
            .body("courseProjects", equalTo(232))
            .body("memberships", equalTo(148))
            .body("lessons", greaterThan(200))
            .body("warnings.size()", greaterThan(0))
            .extract()
            .path("id");

    given().when().get("/api/datasets/" + id).then().statusCode(200).body("id", equalTo(id));
    given().when().get("/api/datasets").then().statusCode(200).body("id", hasItem(id));
    given()
        .when()
        .get("/api/datasets/" + id + "/course-projects")
        .then()
        .statusCode(200)
        .body("$", hasSize(232))
        .body("[0].discipline", notNullValue());
  }

  @Test
  void impossible_input_is_reported_in_the_warnings_and_kept_with_the_dataset() {
    String id =
        given()
            .contentType(ContentType.JSON)
            .queryParam("name", "претоварена")
            .body(Fixtures.overloadedJson())
            .when()
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .body("warnings", hasItem(startsWith("R6: СИТ 1к. 1а – 32 ч. в седмица 1")))
            .extract()
            .path("id");

    // The stored summary (read back from the database) carries the same warnings.
    given()
        .when()
        .get("/api/datasets/" + id)
        .then()
        .statusCode(200)
        .body("warnings", hasItem(startsWith("R6: СИТ 1к. 1а – 32 ч. в седмица 1")));
  }

  @Test
  void a_teacher_who_is_there_twice_is_counted_once_named_and_can_be_planned()
      throws InterruptedException {
    PkTeacher first = Fixtures.sampleExport().getTeachers().getFirst();
    String card = first.getYears().getFirst().getPerfokartas().getFirst().getId();
    ExtractableResponse<Response> sample = importJson(Fixtures.sampleJson());
    ExtractableResponse<Response> twice = importJson(Fixtures.sampleWithFirstTeacherTwiceJson());

    for (String count :
        List.of("teachers", "perfokartas", "rows", "lessons", "courseProjects", "memberships")) {
      assertThat(twice.<Integer>path(count)).as(count).isEqualTo(sample.path(count));
    }
    assertThat(twice.<List<String>>path("warnings"))
        .filteredOn(w -> w.contains(card))
        .singleElement()
        .asString()
        .contains(first.getTeacherName());

    String dataset = twice.path("id");
    String run =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", dataset, "timeLimitSeconds", 2))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");
    ExtractableResponse<Response> state = null;
    for (int i = 0; i < 120; i++) {
      state = given().get("/api/timetables/" + run).then().extract();
      if (!"SOLVING".equals(state.path("status"))) {
        break;
      }
      Thread.sleep(500);
    }
    assertThat(state.<String>path("status")).as(state.asString()).isEqualTo("SOLVED");
  }

  private static ExtractableResponse<Response> importJson(String json) {
    return given()
        .contentType(ContentType.JSON)
        .body(json)
        .post("/api/datasets")
        .then()
        .statusCode(201)
        .extract();
  }

  @Test
  void default_name_is_the_import_time() {
    given()
        .contentType(ContentType.JSON)
        .body("{\"teachers\":[{\"teacherId\":\"t\",\"teacherName\":\"Т\"}]}")
        .when()
        .post("/api/datasets")
        .then()
        .statusCode(201)
        .body("name", org.hamcrest.Matchers.startsWith("Импорт "))
        .body("lessons", equalTo(0));
  }

  @Test
  void a_document_without_teachers_is_rejected() {
    given()
        .contentType(ContentType.JSON)
        .body("{\"teachers\":[]}")
        .when()
        .post("/api/datasets")
        .then()
        .statusCode(400)
        .body("status", equalTo(400))
        .body("detail", notNullValue());
    given()
        .contentType(ContentType.JSON)
        .body("{\"something\":1}")
        .when()
        .post("/api/datasets")
        .then()
        .statusCode(400);
  }

  @Test
  void unknown_dataset_is_404() {
    UUID unknown = UUID.randomUUID();
    given()
        .when()
        .get("/api/datasets/" + unknown)
        .then()
        .statusCode(404)
        .body("status", equalTo(404));
    given().when().get("/api/datasets/" + unknown + "/course-projects").then().statusCode(404);
  }
}
