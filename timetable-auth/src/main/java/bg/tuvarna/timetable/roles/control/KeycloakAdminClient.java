package bg.tuvarna.timetable.roles.control;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.HeaderParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.rest.client.inject.RegisterRestClient;

/**
 * The parts of the Keycloak admin API that assign realm roles. Every call carries the
 * administrator's own access token: the service holds no admin credentials of its own (ADR 0010).
 */
@RegisterRestClient(configKey = "keycloak")
@Path("/admin/realms/{realm}")
@Produces(MediaType.APPLICATION_JSON)
public interface KeycloakAdminClient {

  @GET
  @Path("/users")
  Response findUsers(
      @HeaderParam("Authorization") String authorization,
      @PathParam("realm") String realm,
      @QueryParam("username") String username,
      @QueryParam("exact") boolean exact);

  /** The realm roles the user has. */
  @GET
  @Path("/users/{id}/role-mappings/realm")
  Response realmRoles(
      @HeaderParam("Authorization") String authorization,
      @PathParam("realm") String realm,
      @PathParam("id") String userId);

  /** The realm roles the user could still be given. */
  @GET
  @Path("/users/{id}/role-mappings/realm/available")
  Response availableRealmRoles(
      @HeaderParam("Authorization") String authorization,
      @PathParam("realm") String realm,
      @PathParam("id") String userId);

  @POST
  @Path("/users/{id}/role-mappings/realm")
  @Consumes(MediaType.APPLICATION_JSON)
  Response addRealmRoles(
      @HeaderParam("Authorization") String authorization,
      @PathParam("realm") String realm,
      @PathParam("id") String userId,
      JsonNode roles);

  @DELETE
  @Path("/users/{id}/role-mappings/realm")
  @Consumes(MediaType.APPLICATION_JSON)
  Response removeRealmRoles(
      @HeaderParam("Authorization") String authorization,
      @PathParam("realm") String realm,
      @PathParam("id") String userId,
      JsonNode roles);
}
