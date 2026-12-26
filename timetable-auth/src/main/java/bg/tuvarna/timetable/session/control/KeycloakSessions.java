package bg.tuvarna.timetable.session.control;

import bg.tuvarna.timetable.session.entity.InvalidCredentials;
import bg.tuvarna.timetable.session.entity.KeycloakUnavailable;
import bg.tuvarna.timetable.session.entity.Tokens;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.ProcessingException;
import jakarta.ws.rs.core.Response;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.eclipse.microprofile.rest.client.inject.RestClient;

/**
 * Login, refresh and logout as a thin layer over Keycloak (ADR 0010). Neither the password nor a
 * token is ever logged or put in an exception message.
 */
@ApplicationScoped
public class KeycloakSessions {

  /**
   * The roles of the timetable realm; other roles in the token (offline_access, ...) are dropped.
   */
  static final Set<String> TIMETABLE_ROLES = Set.of("admin", "staff");

  private final KeycloakTokenClient keycloak;
  private final ObjectMapper mapper;
  private final String realm;
  private final String clientId;
  private final String clientSecret;

  @Inject
  public KeycloakSessions(
      @RestClient KeycloakTokenClient keycloak,
      ObjectMapper mapper,
      @ConfigProperty(name = "timetable.auth.realm", defaultValue = "timetable") String realm,
      @ConfigProperty(name = "timetable.auth.client-id", defaultValue = "timetable-auth")
          String clientId,
      @ConfigProperty(name = "timetable.auth.client-secret") String clientSecret) {
    this.keycloak = keycloak;
    this.mapper = mapper;
    this.realm = realm;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  /**
   * Exchanges user name and password for tokens.
   *
   * @throws InvalidCredentials when Keycloak refuses them, whatever the reason
   * @throws KeycloakUnavailable when Keycloak cannot be reached or fails
   */
  public Tokens login(String username, String password) {
    return tokens(
        () -> keycloak.password(realm, "password", clientId, clientSecret, username, password));
  }

  /** Renews the session; the refresh token is rotated by Keycloak. */
  public Tokens refresh(String refreshToken) {
    return tokens(
        () -> keycloak.refresh(realm, "refresh_token", clientId, clientSecret, refreshToken));
  }

  /** Ends the Keycloak session of the refresh token. An unknown or ended session is no error. */
  public void logout(String refreshToken) {
    try (Response response = keycloak.logout(realm, clientId, clientSecret, refreshToken)) {
      int status = response.getStatus();
      if (status >= 500) {
        throw new KeycloakUnavailable(status);
      }
    } catch (ProcessingException e) {
      throw new KeycloakUnavailable(0);
    }
  }

  private Tokens tokens(Call call) {
    try (Response response = call.send()) {
      int status = response.getStatus();
      if (status == 400 || status == 401) {
        throw new InvalidCredentials();
      }
      if (status != 200) {
        throw new KeycloakUnavailable(status);
      }
      JsonNode body = mapper.readTree(response.readEntity(String.class));
      String access = body.path("access_token").asText("");
      String refresh = body.path("refresh_token").asText("");
      if (access.isEmpty() || refresh.isEmpty()) {
        throw new KeycloakUnavailable(status);
      }
      return new Tokens(
          access,
          body.path("expires_in").asInt(0),
          refresh,
          body.path("refresh_expires_in").asInt(0),
          roles(access));
    } catch (ProcessingException | IOException | IllegalArgumentException e) {
      throw new KeycloakUnavailable(0);
    }
  }

  /**
   * The timetable roles in the access token. The token came straight from Keycloak over the back
   * channel, so its payload is read without checking the signature; the other modules check it.
   */
  List<String> roles(String accessToken) throws IOException {
    String[] parts = accessToken.split("\\.", -1);
    if (parts.length != 3) {
      return List.of();
    }
    JsonNode claims =
        mapper.readTree(
            new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8));
    List<String> roles = new ArrayList<>();
    for (JsonNode role : claims.path("realm_access").path("roles")) {
      if (TIMETABLE_ROLES.contains(role.asText())) {
        roles.add(role.asText());
      }
    }
    roles.sort(null);
    return roles;
  }

  @FunctionalInterface
  private interface Call {
    Response send();
  }
}
