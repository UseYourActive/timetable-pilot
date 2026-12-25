package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.api.model.Problem;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;
import org.jspecify.annotations.Nullable;

/** Maps exceptions to RFC 9457 style problem responses. */
public class ProblemMappers {

  @ServerExceptionMapper
  public Response notFound(NotFoundException e) {
    return problem(Response.Status.NOT_FOUND, e.getMessage());
  }

  @ServerExceptionMapper
  public Response badRequest(IllegalArgumentException e) {
    return problem(Response.Status.BAD_REQUEST, e.getMessage());
  }

  public static Response problem(Response.Status status, @Nullable String detail) {
    Problem problem =
        new Problem().title(status.getReasonPhrase()).status(status.getStatusCode()).detail(detail);
    return Response.status(status).type(MediaType.APPLICATION_JSON).entity(problem).build();
  }
}
