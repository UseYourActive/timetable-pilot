package bg.tuvarna.timetable.requests.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import jakarta.ws.rs.client.ClientRequestContext;
import jakarta.ws.rs.core.MultivaluedHashMap;
import jakarta.ws.rs.core.MultivaluedMap;
import org.junit.jupiter.api.Test;

class RequestNumberClientFilterTest {

  @Test
  void a_call_to_the_server_carries_the_number_of_the_current_work() {
    MultivaluedMap<String, Object> headers = new MultivaluedHashMap<>();
    ClientRequestContext request = mock(ClientRequestContext.class);
    when(request.getHeaders()).thenReturn(headers);

    RequestNumber.within(
        "planning-run-0042", () -> new RequestNumberClientFilter().filter(request));

    assertThat(headers.getFirst(RequestNumber.HEADER)).isEqualTo("planning-run-0042");
  }

  @Test
  void without_a_number_no_header_is_sent() {
    MultivaluedMap<String, Object> headers = new MultivaluedHashMap<>();
    ClientRequestContext request = mock(ClientRequestContext.class);
    when(request.getHeaders()).thenReturn(headers);

    new RequestNumberClientFilter().filter(request);

    assertThat(headers).isEmpty();
  }
}
