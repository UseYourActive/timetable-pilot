package bg.tuvarna.timetable.session.control;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * The numbers of the logins (#312, table in docs/architecture/08-concepts.md). The only label is
 * the outcome; a user name or an address never becomes a label.
 */
@ApplicationScoped
public class LoginMetrics {

  static final String LOGINS = "timetable.login";

  private final MeterRegistry registry;

  public LoginMetrics(MeterRegistry registry) {
    this.registry = registry;
  }

  /** The user logged in. */
  public void succeeded() {
    count("succeeded");
  }

  /** Wrong user name or password. */
  public void failed() {
    count("failed");
  }

  /** Refused without asking Keycloak: too many failed attempts. */
  public void blocked() {
    count("blocked");
  }

  /** Keycloak did not answer. */
  public void unavailable() {
    count("unavailable");
  }

  private void count(String outcome) {
    Counter.builder(LOGINS)
        .description("Login attempts by outcome")
        .tag("outcome", outcome)
        .register(registry)
        .increment();
  }
}
