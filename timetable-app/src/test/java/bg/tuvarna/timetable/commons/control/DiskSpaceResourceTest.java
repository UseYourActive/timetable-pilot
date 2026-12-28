package bg.tuvarna.timetable.commons.control;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** #317: /q/metrics has the free and total space of the server's disk for the alert rules. */
@QuarkusTest
@Tag("component")
class DiskSpaceResourceTest {

  @Test
  void the_metrics_show_free_and_total_space_of_the_root_disk() {
    String metrics = given().get("/q/metrics").then().statusCode(200).extract().asString();
    double free = value(metrics, "disk_free_bytes");
    double total = value(metrics, "disk_total_bytes");
    assertThat(total).isPositive();
    assertThat(free).isPositive().isLessThanOrEqualTo(total);
  }

  private static double value(String metrics, String name) {
    Matcher m =
        Pattern.compile("^" + name + "\\{path=\"/\"\\} (\\S+)$", Pattern.MULTILINE)
            .matcher(metrics);
    assertThat(m.find()).as(name + " in /q/metrics").isTrue();
    return Double.parseDouble(m.group(1));
  }
}
