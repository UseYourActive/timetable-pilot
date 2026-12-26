package bg.tuvarna.timetable.session.entity;

/** Keycloak did not answer or answered with an error that is not about the credentials. */
public final class KeycloakUnavailable extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public KeycloakUnavailable(int status) {
    super("Keycloak answered with status " + status, null, false, false);
  }
}
