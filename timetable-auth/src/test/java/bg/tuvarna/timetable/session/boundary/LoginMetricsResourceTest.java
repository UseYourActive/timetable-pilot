package bg.tuvarna.timetable.session.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.session.control.LoginAttemptLimiter;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** #312: logins are counted by outcome on /q/metrics, without a user name in any label. */
@QuarkusTest
@Tag("component")
@QuarkusTestResource(value = KeycloakResource.class, restrictToAnnotatedClass = false)
class LoginMetricsResourceTest {

  private static final String FAILED = "timetable_login_total{outcome=\"failed\"}";
  private static final String SUCCEEDED = "timetable_login_total{outcome=\"succeeded\"}";
  private static final String BLOCKED = "timetable_login_total{outcome=\"blocked\"}";

  @Inject LoginAttemptLimiter limiter;

  @BeforeEach
  void forgetFailures() {
    limiter.reset();
  }

  @Test
  void a_failed_login_raises_the_counter_without_a_user_name_in_any_label() {
    String before = metrics();

    SessionResourceTest.login("metrics.probe", "wrong-password").then().statusCode(401);

    String after = metrics();
    assertThat(value(after, FAILED) - value(before, FAILED)).isEqualTo(1);
    assertThat(after).doesNotContain("metrics.probe").doesNotContain("metrics_probe");
    Matcher labels =
        Pattern.compile("^timetable_\\w+\\{([^}]*)}", Pattern.MULTILINE).matcher(after);
    while (labels.find()) {
      assertThat(labels.group(1)).matches("outcome=\"(succeeded|failed|blocked|unavailable)\"");
    }
  }

  @Test
  void successes_and_blocked_attempts_are_counted() {
    String before = metrics();

    SessionResourceTest.login(SessionResourceTest.ADMIN, SessionResourceTest.ADMIN_PASSWORD)
        .then()
        .statusCode(200);
    for (int i = 0; i < 5; i++) {
      SessionResourceTest.login(KeycloakResource.GUESSED_USER, "wrong-" + i).then().statusCode(401);
    }
    SessionResourceTest.login(KeycloakResource.GUESSED_USER, KeycloakResource.GUESSED_PASSWORD)
        .then()
        .statusCode(429);

    String after = metrics();
    assertThat(value(after, SUCCEEDED) - value(before, SUCCEEDED)).isEqualTo(1);
    assertThat(value(after, BLOCKED) - value(before, BLOCKED)).isEqualTo(1);
    assertThat(value(after, FAILED) - value(before, FAILED)).isEqualTo(5);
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
