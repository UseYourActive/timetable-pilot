package bg.tuvarna.timetable.session.control;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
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
}
