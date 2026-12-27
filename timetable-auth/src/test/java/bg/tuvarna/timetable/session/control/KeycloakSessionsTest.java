package bg.tuvarna.timetable.session.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.session.entity.InvalidCredentials;
import bg.tuvarna.timetable.session.entity.KeycloakUnavailable;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.ProcessingException;
import jakarta.ws.rs.core.Response;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class KeycloakSessionsTest {

  private final KeycloakSessions sessions =
      new KeycloakSessions(null, new ObjectMapper(), "timetable", "timetable-auth", "secret");

  private static String jwt(String claims) {
    Base64.Encoder enc = Base64.getUrlEncoder().withoutPadding();
    return enc.encodeToString("{}".getBytes(StandardCharsets.UTF_8))
        + "."
        + enc.encodeToString(claims.getBytes(StandardCharsets.UTF_8))
        + ".sig";
  }

  @Test
  void only_the_timetable_roles_are_kept_sorted() throws Exception {
    String token =
        jwt("{\"realm_access\":{\"roles\":[\"staff\",\"offline_access\",\"admin\",\"uma\"]}}");

    assertThat(sessions.roles(token)).containsExactly("admin", "staff");
  }

  @Test
  void a_token_without_roles_or_not_a_jwt_has_none() throws Exception {
    assertThat(sessions.roles(jwt("{\"sub\":\"x\"}"))).isEmpty();
    assertThat(sessions.roles("opaque")).isEmpty();
  }

  /** Answers every call with one status and body, or fails like an unreachable Keycloak. */
  private static KeycloakSessions answering(int status, String body) {
    KeycloakTokenClient client =
        new KeycloakTokenClient() {
          private Response answer() {
            if (status == 0) {
              throw new ProcessingException("connection refused");
            }
            return Response.status(status).entity(body).build();
          }

          @Override
          public Response password(
              String realm, String grant, String id, String secret, String user, String pw) {
            return answer();
          }

          @Override
          public Response refresh(
              String realm, String grant, String id, String secret, String token) {
            return answer();
          }

          @Override
          public Response logout(String realm, String id, String secret, String token) {
            return answer();
          }
        };
    return new KeycloakSessions(client, new ObjectMapper(), "timetable", "timetable-auth", "s");
  }

  @Test
  void a_refusal_with_400_or_401_is_invalid_credentials() {
    assertThatThrownBy(() -> answering(400, "{}").login("a", "b"))
        .isInstanceOf(InvalidCredentials.class);
    assertThatThrownBy(() -> answering(401, "{}").refresh("r"))
        .isInstanceOf(InvalidCredentials.class);
  }

  @Test
  void other_failures_are_keycloak_unavailable() {
    assertThatThrownBy(() -> answering(503, "{}").login("a", "b"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() -> answering(0, "").login("a", "b"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() -> answering(200, "not json").login("a", "b"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() -> answering(200, "{\"access_token\":\"a.b.c\"}").login("a", "b"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() -> answering(200, "{\"refresh_token\":\"r\"}").login("a", "b"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() ->
            answering(200, "{\"access_token\":\"a.%%%.c\",\"refresh_token\":\"r\"}")
                .login("a", "b"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() -> answering(500, "").logout("r"))
        .isInstanceOf(KeycloakUnavailable.class);
    assertThatThrownBy(() -> answering(0, "").logout("r")).isInstanceOf(KeycloakUnavailable.class);
  }

  @Test
  void a_logout_of_an_ended_session_is_no_error() {
    assertThatCode(() -> answering(400, "{}").logout("r")).doesNotThrowAnyException();
    assertThatCode(() -> answering(204, "").logout("r")).doesNotThrowAnyException();
  }
}
