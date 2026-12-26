package bg.tuvarna.timetable.session.control;

import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.FormParam;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.rest.client.inject.RegisterRestClient;

/**
 * The OpenID Connect endpoints of the timetable realm. Methods return the raw response, so a
 * refusal is a status to map rather than an exception whose message could end up in a log.
 */
@RegisterRestClient(configKey = "keycloak")
@Path("/realms/{realm}/protocol/openid-connect")
@Consumes(MediaType.APPLICATION_FORM_URLENCODED)
@Produces(MediaType.APPLICATION_JSON)
public interface KeycloakTokenClient {

  @POST
  @Path("/token")
  Response password(
      @jakarta.ws.rs.PathParam("realm") String realm,
      @FormParam("grant_type") String grantType,
      @FormParam("client_id") String clientId,
      @FormParam("client_secret") String clientSecret,
      @FormParam("username") String username,
      @FormParam("password") String password);

  @POST
  @Path("/token")
  Response refresh(
      @jakarta.ws.rs.PathParam("realm") String realm,
      @FormParam("grant_type") String grantType,
      @FormParam("client_id") String clientId,
      @FormParam("client_secret") String clientSecret,
      @FormParam("refresh_token") String refreshToken);

  @POST
  @Path("/logout")
  Response logout(
      @jakarta.ws.rs.PathParam("realm") String realm,
      @FormParam("client_id") String clientId,
      @FormParam("client_secret") String clientSecret,
      @FormParam("refresh_token") String refreshToken);
}
