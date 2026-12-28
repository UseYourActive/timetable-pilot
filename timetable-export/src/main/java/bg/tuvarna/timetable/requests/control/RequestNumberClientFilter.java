package bg.tuvarna.timetable.requests.control;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import jakarta.ws.rs.client.ClientRequestContext;
import jakarta.ws.rs.client.ClientRequestFilter;

/**
 * Passes the request number of the current work (an outbox event) on to the server (ticket #314),
 * so the server's log lines of the export carry the same number.
 */
public class RequestNumberClientFilter implements ClientRequestFilter {

  @Override
  public void filter(ClientRequestContext request) {
    String number = RequestNumber.current();
    if (number != null) {
      request.getHeaders().putSingle(RequestNumber.HEADER, number);
    }
  }
}
