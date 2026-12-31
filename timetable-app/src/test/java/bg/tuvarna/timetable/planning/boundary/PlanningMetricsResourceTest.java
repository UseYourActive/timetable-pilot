package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** #312: after planning the sample, /q/metrics shows the finished run, its duration and score. */
@QuarkusTest
@Tag("component")
@TestSecurity(user = "maria", roles = "staff")
class PlanningMetricsResourceTest {

  private static final String FINISHED =
      "timetable_planning_runs_total{event=\"finished\",kind=\"timetable\"}";
  private static final String STARTED =
      "timetable_planning_runs_total{event=\"started\",kind=\"timetable\"}";
  private static final String DURATION_COUNT =
      "timetable_planning_duration_seconds_count{kind=\"timetable\",outcome=\"finished\"}";
  private static final String DURATION_SUM =
      "timetable_planning_duration_seconds_sum{kind=\"timetable\",outcome=\"finished\"}";
  private static final String HARD = "timetable_planning_score{kind=\"timetable\",level=\"hard\"}";
  private static final String SOFT = "timetable_planning_score{kind=\"timetable\",level=\"soft\"}";
  private static final String IMPORTS = "timetable_import_total{outcome=\"accepted\"}";
  private static final String IMPORT_COUNT =
      "timetable_import_duration_seconds_count{outcome=\"accepted\"}";

  @Test
  void planning_the_sample_shows_one_finished_run_with_its_duration_and_score()
      throws InterruptedException {
    String before = metrics();
    String datasetId =
        given()
            .contentType(ContentType.JSON)
            .body(Fixtures.sampleJson())
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id");
    String id =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 2))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");
    String score = null;
    for (int i = 0; i < 60 && score == null; i++) {
      var run = given().get("/api/timetables/" + id).then().extract();
      if (!"SOLVING".equals(run.path("status"))) {
        assertThat(run.<String>path("status")).isEqualTo("SOLVED");
        score = run.path("score");
      } else {
        Thread.sleep(500);
      }
    }
    assertThat(score).as("the run ends").isNotNull();
    String after = metrics();

    assertThat(value(after, FINISHED) - value(before, FINISHED)).isEqualTo(1);
    assertThat(value(after, STARTED) - value(before, STARTED)).isEqualTo(1);
    assertThat(value(after, DURATION_COUNT) - value(before, DURATION_COUNT)).isEqualTo(1);
    assertThat(value(after, DURATION_SUM) - value(before, DURATION_SUM)).isGreaterThan(1.0);
    // The score of the run, e.g. "0hard/-1234soft", is the score of the gauges.
    Matcher parts = Pattern.compile("(-?\\d+)hard/(-?\\d+)soft").matcher(score);
    assertThat(parts.matches()).as(score).isTrue();
    assertThat(value(after, HARD)).isEqualTo(Double.parseDouble(parts.group(1)));
    assertThat(value(after, SOFT)).isEqualTo(Double.parseDouble(parts.group(2)));
    // The import before it is counted with its duration.
    assertThat(value(after, IMPORTS) - value(before, IMPORTS)).isEqualTo(1);
    assertThat(value(after, IMPORT_COUNT) - value(before, IMPORT_COUNT)).isEqualTo(1);
    // No label carries a run or dataset id.
    assertThat(after).doesNotContain(id).doesNotContain(datasetId);
  }

  @Test
  void the_metrics_have_only_the_labels_of_the_table() {
    String text = metrics();
    Matcher labels = Pattern.compile("^timetable_\\w+\\{([^}]*)}", Pattern.MULTILINE).matcher(text);
    while (labels.find()) {
      for (String pair : labels.group(1).split(",")) {
        assertThat(pair.substring(0, pair.indexOf('='))).isIn("kind", "event", "outcome", "level");
      }
    }
  }

  private static String metrics() {
    return given().get("/q/metrics").then().statusCode(200).extract().asString();
  }

  /** The value of a line of the Prometheus text, 0 when it is not there yet. */
  private static double value(String text, String series) {
    for (String line : text.split("\n")) {
      if (line.startsWith(series + " ")) {
        // An exemplar of the current trace may follow the value: "value # {span_id=..} ..".
        return Double.parseDouble(line.substring(series.length() + 1).split(" # ")[0].trim());
      }
    }
    return 0;
  }
}
