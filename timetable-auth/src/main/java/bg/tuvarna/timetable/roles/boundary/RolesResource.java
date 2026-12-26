package bg.tuvarna.timetable.roles.boundary;

import static bg.tuvarna.timetable.commons.boundary.Problems.problem;

import bg.tuvarna.timetable.api.auth.RolesApi;
import bg.tuvarna.timetable.roles.control.RoleAssignments;
import bg.tuvarna.timetable.roles.control.RoleAssignments.Outcome;
import bg.tuvarna.timetable.session.entity.KeycloakUnavailable;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.jwt.JsonWebToken;

/**
 * Role assignment (ADR 0010). Only administrators: the token is checked here first and again by
 * Keycloak, whose realm role admin carries the user-management rights of the realm.
 */
@RolesAllowed("admin")
public class RolesResource implements RolesApi {

  private final RoleAssignments assignments;
  private final JsonWebToken token;

  @Inject
  public RolesResource(RoleAssignments assignments, JsonWebToken token) {
    this.assignments = assignments;
    this.token = token;
  }

  @Override
  public Response assignRole(String username, String role) {
    return answer(() -> assignments.assign(token.getRawToken(), username, role));
  }

  @Override
  public Response removeRole(String username, String role) {
    return answer(() -> assignments.remove(token.getRawToken(), username, role));
  }

  private static Response answer(Change change) {
    try {
      return switch (change.run()) {
        case DONE -> Response.noContent().build();
        case NO_SUCH_USER -> problem(404, "No such user").build();
        case FORBIDDEN -> problem(403, "Keycloak refused the change").build();
      };
    } catch (KeycloakUnavailable e) {
      return problem(503, "Keycloak is not available right now").build();
    }
  }

  @FunctionalInterface
  private interface Change {
    Outcome run();
  }
}
