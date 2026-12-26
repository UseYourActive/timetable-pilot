package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.api.auth.model.Problem;
import jakarta.ws.rs.core.Response;

/**
 * Error answers in the RFC 9457 shape; never with a token, a password or the reason of a refusal.
 */
public final class Problems {

  public static final String PROBLEM_JSON = "application/problem+json";

  private Problems() {}

  public static Response.ResponseBuilder problem(int status, String title) {
    return Response.status(status)
        .type(PROBLEM_JSON)
        .entity(new Problem().status(status).title(title));
  }
}
