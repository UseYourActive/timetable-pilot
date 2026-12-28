package bg.tuvarna.timetable.requests.boundary;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The request number at the entrance of the export service (ticket #314). */
@QuarkusTest
@Tag("component")
class RequestNumberFilterTest {

  @TestHTTPResource("/q/health/live")
  URI live;

  private final HttpClient http = HttpClient.newHttpClient();

  @Test
  void a_missing_number_is_created() throws Exception {
    HttpResponse<String> answer = get(null);

    assertThat(answer.statusCode()).isEqualTo(200);
    assertThat(answer.headers().firstValue(RequestNumber.HEADER)).get().asString().hasSize(36);
  }

  @Test
  void a_valid_number_is_kept() throws Exception {
    assertThat(get("export-check-0001").headers().firstValue(RequestNumber.HEADER))
        .contains("export-check-0001");
  }

  @Test
  void an_invalid_number_is_replaced() throws Exception {
    String replaced = get("bad;number").headers().firstValue(RequestNumber.HEADER).orElseThrow();

    assertThat(replaced).hasSize(36).isNotEqualTo("bad;number");
  }

  private HttpResponse<String> get(@Nullable String number) throws Exception {
    HttpRequest.Builder request = HttpRequest.newBuilder(live).GET();
    if (number != null) {
      request.header(RequestNumber.HEADER, number);
    }
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }
}
