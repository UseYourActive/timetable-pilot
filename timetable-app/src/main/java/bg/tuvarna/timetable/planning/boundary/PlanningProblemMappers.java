package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.commons.boundary.ProblemMappers;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException;
import jakarta.ws.rs.core.Response;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;

/**
 * Maps planning errors to problem responses: a forbidden publication step or a stale edit is a
 * conflict.
 */
public class PlanningProblemMappers {

  @ServerExceptionMapper
  public Response conflict(TransitionNotAllowedException e) {
    return ProblemMappers.problem(Response.Status.CONFLICT, e.getMessage());
  }

  @ServerExceptionMapper
  public Response conflict(EditConflictException e) {
    return ProblemMappers.problem(Response.Status.CONFLICT, e.getMessage());
  }
}
