package bg.tuvarna.timetable.session.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class TokensTest {

  @Test
  void to_string_shows_neither_token() {
    Tokens tokens = new Tokens("access-secret", 300, "refresh-secret", 1800, List.of("staff"));

    assertThat(tokens.toString())
        .doesNotContain("access-secret")
        .doesNotContain("refresh-secret")
        .contains("300")
        .contains("staff");
  }

  @Test
  void the_roles_are_copied() {
    List<String> roles = new ArrayList<>(List.of("admin"));
    Tokens tokens = new Tokens("a", 1, "r", 1, roles);
    roles.add("staff");

    assertThat(tokens.roles()).containsExactly("admin");
  }

  @Test
  void the_exceptions_carry_no_credentials() {
    assertThat(new InvalidCredentials().getMessage()).isEqualTo("invalid credentials");
    assertThat(new InvalidCredentials().getStackTrace()).isEmpty();
    assertThat(new KeycloakUnavailable(502).getMessage()).contains("502");
  }
}
