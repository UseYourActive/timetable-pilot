package bg.tuvarna.timetable.session.boundary;

/** The users of the test Keycloak (keycloak/dev and those {@link KeycloakResource} adds). */
public final class KeycloakTestUsers {

  public static final String ADMIN = SessionResourceTest.ADMIN;
  public static final String ADMIN_PASSWORD = SessionResourceTest.ADMIN_PASSWORD;
  public static final String STAFF = "staff.dev";
  public static final String STAFF_PASSWORD = "dev-staff-password";
  public static final String PLAIN_USER = KeycloakResource.PLAIN_USER;
  public static final String PLAIN_PASSWORD = KeycloakResource.PLAIN_PASSWORD;

  private KeycloakTestUsers() {}
}
