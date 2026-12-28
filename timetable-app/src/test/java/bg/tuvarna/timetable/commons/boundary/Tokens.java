package bg.tuvarna.timetable.commons.boundary;

import io.smallrye.jwt.build.Jwt;
import io.smallrye.jwt.util.KeyUtils;
import java.security.PrivateKey;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Bearer tokens shaped like those of the Keycloak realm (audience {@code timetable-api}, roles in
 * {@code realm_access/roles}), signed with the test key whose public half the test profile trusts,
 * or with another key.
 */
public final class Tokens {

  static final String AUDIENCE = "timetable-api";

  private Tokens() {}

  /** A valid token of the user with the given realm roles, for five minutes. */
  public static String of(String user, String... roles) {
    return sign(user, AUDIENCE, Instant.now().plusSeconds(300), key("privateKey.pem"), roles);
  }

  /** A token that expired an hour ago. */
  public static String expired(String user, String... roles) {
    return sign(user, AUDIENCE, Instant.now().minusSeconds(3600), key("privateKey.pem"), roles);
  }

  /** A token signed by a key the server does not trust. */
  public static String badlySigned(String user, String... roles) {
    return sign(user, AUDIENCE, Instant.now().plusSeconds(300), key("otherKey.pem"), roles);
  }

  /** A token of the right signer for another client. */
  public static String forAnotherAudience(String user, String... roles) {
    return sign(user, "account", Instant.now().plusSeconds(300), key("privateKey.pem"), roles);
  }

  private static String sign(
      String user, String audience, Instant expires, PrivateKey key, String... roles) {
    return Jwt.claims()
        .subject(user)
        .claim("preferred_username", user)
        .audience(audience)
        .issuer("http://localhost:8180/realms/timetable")
        .issuedAt(expires.minusSeconds(300))
        .expiresAt(expires)
        .claim("realm_access", Map.of("roles", List.of(roles)))
        .jws()
        .sign(key);
  }

  private static PrivateKey key(String name) {
    try {
      return KeyUtils.readPrivateKey("/security/" + name);
    } catch (Exception e) {
      throw new IllegalStateException("No test key " + name, e);
    }
  }
}
