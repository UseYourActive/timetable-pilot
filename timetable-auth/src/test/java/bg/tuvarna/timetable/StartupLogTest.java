package bg.tuvarna.timetable;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;
import io.quarkus.test.common.TestResourceScope;
import io.quarkus.test.common.WithTestResource;
import io.quarkus.test.junit.QuarkusTest;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * The authentication service starts with its default configuration without the warning
 * "OpenTelemetry API usage issue detected" (ticket #438), so a search for warnings finds only real
 * ones.
 */
@QuarkusTest
@WithTestResource(value = StartupLogTest.UsageLog.class, scope = TestResourceScope.GLOBAL)
@Tag("component")
class StartupLogTest {

  /** Set by {@link UsageLog}; the messages since before the start of the service. */
  List<String> usageWarnings;

  @Test
  void the_start_logs_no_opentelemetry_usage_warning() {
    assertThat(usageWarnings).isEmpty();
  }

  /**
   * Listens from before the service starts: the warning comes only once, during the start. It
   * belongs to the whole module, like Keycloak: a test resource of this class alone would make
   * Quarkus start the service and Keycloak a second time for the other classes (ticket #963).
   */
  public static class UsageLog extends Handler implements QuarkusTestResourceLifecycleManager {

    private final Logger logger = Logger.getLogger("io.opentelemetry.usage");
    private final List<String> warnings = new CopyOnWriteArrayList<>();

    @Override
    public Map<String, String> start() {
      logger.addHandler(this);
      return Map.of();
    }

    /** Quarkus calls this for every test class of the module; only this one has the field. */
    @Override
    public void inject(Object testInstance) {
      if (testInstance instanceof StartupLogTest test) {
        test.usageWarnings = warnings;
      }
    }

    @Override
    public void stop() {
      logger.removeHandler(this);
    }

    @Override
    public void publish(LogRecord entry) {
      if (entry.getLevel().intValue() >= Level.WARNING.intValue()) {
        warnings.add(entry.getMessage());
      }
    }

    @Override
    public void flush() {}

    @Override
    public void close() {}
  }
}
