package bg.tuvarna.timetable.roles.control;

import bg.tuvarna.timetable.session.entity.KeycloakUnavailable;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.ProcessingException;
import jakarta.ws.rs.core.Response;
import java.io.IOException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.jboss.logging.Logger;

/**
 * Gives and takes the realm roles admin and staff, through the Keycloak admin API. The role is
 * looked up among the user's assigned or assignable roles, so the administrator needs only the
 * realm-management roles view-users and manage-users (composites of the realm role admin), not
 * view-realm. Both changes are idempotent.
 */
@ApplicationScoped
public class RoleAssignments {

  /** The outcome of one change. */
  public enum Outcome {
    DONE,
    NO_SUCH_USER,
    FORBIDDEN
  }

  private static final Logger LOG = Logger.getLogger(RoleAssignments.class);

  private final KeycloakAdminClient keycloak;
  private final ObjectMapper mapper;
  private final String realm;

  @Inject
  public RoleAssignments(
      @RestClient KeycloakAdminClient keycloak,
      ObjectMapper mapper,
      @ConfigProperty(name = "timetable.auth.realm", defaultValue = "timetable") String realm) {
    this.keycloak = keycloak;
    this.mapper = mapper;
    this.realm = realm;
  }

  public Outcome assign(String accessToken, String username, String role) {
    return change(accessToken, username, role, true);
  }

  public Outcome remove(String accessToken, String username, String role) {
    return change(accessToken, username, role, false);
  }

  private Outcome change(String accessToken, String username, String role, boolean add) {
    String bearer = "Bearer " + accessToken;
    try {
      JsonNode users;
      try (Response found = keycloak.findUsers(bearer, realm, username, true)) {
        if (refused(found)) {
          return Outcome.FORBIDDEN;
        }
        users = body(found);
      }
      if (!users.isArray() || users.isEmpty()) {
        return Outcome.NO_SUCH_USER;
      }
      String userId = users.get(0).path("id").asText();
      ArrayNode roles = mapper.createArrayNode();
      try (Response candidates =
          add
              ? keycloak.availableRealmRoles(bearer, realm, userId)
              : keycloak.realmRoles(bearer, realm, userId)) {
        if (refused(candidates)) {
          return Outcome.FORBIDDEN;
        }
        for (JsonNode candidate : body(candidates)) {
          if (role.equals(candidate.path("name").asText())) {
            roles.add(candidate);
          }
        }
      }
      if (roles.isEmpty()) {
        // Already given (or already taken): nothing to change.
        return Outcome.DONE;
      }
      try (Response changed =
          add
              ? keycloak.addRealmRoles(bearer, realm, userId, roles)
              : keycloak.removeRealmRoles(bearer, realm, userId, roles)) {
        if (refused(changed)) {
          return Outcome.FORBIDDEN;
        }
        ok(changed);
      }
      LOG.infof("Role %s %s %s", role, add ? "given to" : "taken from", username);
      return Outcome.DONE;
    } catch (ProcessingException | IOException e) {
      throw new KeycloakUnavailable(0);
    }
  }

  private static boolean refused(Response response) {
    return response.getStatus() == 401 || response.getStatus() == 403;
  }

  private JsonNode body(Response response) throws IOException {
    ok(response);
    return mapper.readTree(response.readEntity(String.class));
  }

  private static void ok(Response response) {
    if (response.getStatus() >= 300) {
      throw new KeycloakUnavailable(response.getStatus());
    }
  }
}
