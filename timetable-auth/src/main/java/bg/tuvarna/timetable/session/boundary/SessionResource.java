package bg.tuvarna.timetable.session.boundary;

import static bg.tuvarna.timetable.commons.boundary.Problems.problem;

import bg.tuvarna.timetable.api.auth.SessionApi;
import bg.tuvarna.timetable.api.auth.model.LoginRequest;
import bg.tuvarna.timetable.api.auth.model.Role;
import bg.tuvarna.timetable.api.auth.model.Session;
import bg.tuvarna.timetable.session.control.KeycloakSessions;
import bg.tuvarna.timetable.session.control.LoginAttemptLimiter;
import bg.tuvarna.timetable.session.control.LoginAttemptLimiter.Attempt;
import bg.tuvarna.timetable.session.control.LoginMetrics;
import bg.tuvarna.timetable.session.entity.InvalidCredentials;
import bg.tuvarna.timetable.session.entity.KeycloakUnavailable;
import bg.tuvarna.timetable.session.entity.Tokens;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.net.SocketAddress;
import jakarta.inject.Inject;
import jakarta.ws.rs.core.NewCookie;
import jakarta.ws.rs.core.Response;
import java.time.Duration;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.jspecify.annotations.Nullable;

/**
 * Login, refresh and logout (F14, ADR 0010). The access token goes to the browser in the body and
 * is kept in memory there; the refresh token only travels in an HttpOnly, SameSite=Strict cookie
 * limited to /auth, so page scripts can never read it. Log lines carry neither tokens nor
 * passwords; the user name is logged only on success.
 *
 * <p>A name locked by too many failures ({@link LoginAttemptLimiter}) answers {@code 429} to a
 * wrong password and to the right password of anybody but an administrator; an administrator's
 * right password gets in from any address that is not limited itself (ticket 352).
 */
public class SessionResource implements SessionApi {

  public static final String COOKIE = "timetable_refresh";
  static final String COOKIE_PATH = "/auth";

  /** The role whose right password passes a name locked by failures from other addresses. */
  static final String ADMIN = "admin";

  private static final Logger LOG = Logger.getLogger(SessionResource.class);

  private final KeycloakSessions sessions;
  private final LoginAttemptLimiter limiter;
  private final LoginMetrics metrics;
  private final boolean secureCookie;

  private final HttpServerRequest request;

  @Inject
  public SessionResource(
      KeycloakSessions sessions,
      LoginAttemptLimiter limiter,
      LoginMetrics metrics,
      HttpServerRequest request,
      @ConfigProperty(name = "timetable.auth.cookie.secure", defaultValue = "true")
          boolean secureCookie) {
    this.sessions = sessions;
    this.limiter = limiter;
    this.metrics = metrics;
    this.request = request;
    this.secureCookie = secureCookie;
  }

  @Override
  public Response login(LoginRequest login) {
    String username = login.getUsername();
    String address = clientAddress();
    Attempt attempt = limiter.attempt(username, address);
    if (attempt.refused()) {
      LOG.info("Login refused: too many failed attempts");
      metrics.blocked();
      return tooMany(attempt.refusedFor().orElseThrow());
    }
    try {
      Tokens tokens = sessions.login(username, login.getPassword());
      if (attempt.nameLocked() && !tokens.roles().contains(ADMIN)) {
        end(tokens);
        LOG.info("Login refused: too many failed attempts");
        return tooMany(attempt.lockedFor().orElseThrow());
      }
      limiter.succeeded(attempt);
      metrics.succeeded();
      LOG.infof("Login of %s", username);
      return session(tokens);
    } catch (InvalidCredentials e) {
      if (attempt.nameLocked()) {
        LOG.info("Login refused: too many failed attempts");
        return tooMany(attempt.lockedFor().orElseThrow());
      }
      LOG.info("Login failed: invalid credentials");
      metrics.failed();
      return invalid();
    } catch (KeycloakUnavailable e) {
      limiter.abandoned(attempt);
      metrics.unavailable();
      return unavailable(e);
    }
  }

  @Override
  public Response refresh(@Nullable String refreshToken) {
    if (refreshToken == null || refreshToken.isBlank()) {
      return invalid();
    }
    try {
      return session(sessions.refresh(refreshToken));
    } catch (InvalidCredentials e) {
      return Response.fromResponse(invalid()).cookie(clearedCookie()).build();
    } catch (KeycloakUnavailable e) {
      return unavailable(e);
    }
  }

  @Override
  public Response logout(@Nullable String refreshToken) {
    if (refreshToken != null && !refreshToken.isBlank()) {
      try {
        sessions.logout(refreshToken);
      } catch (KeycloakUnavailable e) {
        return unavailable(e);
      }
    }
    return Response.noContent().cookie(clearedCookie()).build();
  }

  /**
   * Ends the Keycloak session of a login that the name's lock refuses (ticket 352). The answer
   * stays {@code 429} even when Keycloak cannot be reached, so the right password is never told
   * apart.
   */
  private void end(Tokens tokens) {
    try {
      sessions.logout(tokens.refreshToken());
    } catch (KeycloakUnavailable e) {
      LOG.warn(e.getMessage());
    }
  }

  private Response session(Tokens tokens) {
    Session body = new Session().accessToken(tokens.accessToken()).expiresIn(tokens.expiresIn());
    tokens.roles().forEach(role -> body.addRolesItem(Role.fromValue(role)));
    return Response.ok(body)
        .cookie(cookie(tokens.refreshToken(), tokens.refreshExpiresIn()))
        .header("Cache-Control", "no-store")
        .build();
  }

  private NewCookie cookie(String value, int maxAge) {
    return new NewCookie.Builder(COOKIE)
        .value(value)
        .path(COOKIE_PATH)
        .maxAge(maxAge)
        .httpOnly(true)
        .secure(secureCookie)
        .sameSite(NewCookie.SameSite.STRICT)
        .build();
  }

  private NewCookie clearedCookie() {
    return cookie("", 0);
  }

  private String clientAddress() {
    SocketAddress remote = request.remoteAddress();
    return remote == null ? "unknown" : remote.hostAddress();
  }

  private static Response invalid() {
    return problem(401, "Invalid user name or password").build();
  }

  private static Response tooMany(Duration wait) {
    long seconds = Math.max(1, (wait.toMillis() + 999) / 1000);
    return problem(429, "Too many failed logins, try again later")
        .header("Retry-After", seconds)
        .build();
  }

  private static Response unavailable(KeycloakUnavailable e) {
    LOG.warn(e.getMessage());
    return problem(503, "Login is not available right now").build();
  }
}
