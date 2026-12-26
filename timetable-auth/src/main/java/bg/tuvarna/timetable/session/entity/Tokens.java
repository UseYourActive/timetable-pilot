package bg.tuvarna.timetable.session.entity;

import java.util.List;
import java.util.Objects;

/**
 * The tokens of one Keycloak session. {@link #toString()} hides both tokens, so a record that ends
 * up in a log line never carries them.
 *
 * @param accessToken the signed access token for the Authorization header
 * @param expiresIn seconds until the access token expires
 * @param refreshToken the token that renews the session; only ever sent in the HttpOnly cookie
 * @param refreshExpiresIn seconds until the refresh token expires
 * @param roles the roles of the timetable realm the user holds (admin, staff)
 */
public record Tokens(
    String accessToken,
    int expiresIn,
    String refreshToken,
    int refreshExpiresIn,
    List<String> roles) {

  public Tokens {
    Objects.requireNonNull(accessToken, "accessToken");
    Objects.requireNonNull(refreshToken, "refreshToken");
    roles = List.copyOf(roles);
  }

  @Override
  public String toString() {
    return "Tokens[expiresIn=" + expiresIn + ", roles=" + roles + "]";
  }
}
