package bg.tuvarna.timetable.commons.boundary;

/**
 * The realm roles of ADR 0010 that the access rules name (F14, Q004). The rule of every endpoint is
 * listed in {@code docs/architecture/access.md}.
 */
public final class Roles {

  /** University staff who import data, generate, edit and publish. */
  public static final String STAFF = "staff";

  /** The administrator: everything staff may do, plus role assignment in the auth service. */
  public static final String ADMIN = "admin";

  private Roles() {}
}
