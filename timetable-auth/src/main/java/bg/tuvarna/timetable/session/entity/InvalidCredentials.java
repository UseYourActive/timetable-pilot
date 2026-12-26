package bg.tuvarna.timetable.session.entity;

/**
 * Keycloak refused the user name and password, or the refresh token. Deliberately carries no
 * detail: the answer must not say whether the user or the password was wrong.
 */
public final class InvalidCredentials extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public InvalidCredentials() {
    super("invalid credentials", null, false, false);
  }
}
