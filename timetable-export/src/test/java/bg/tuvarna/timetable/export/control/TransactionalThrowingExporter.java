package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.UUID;

/**
 * A test format that is itself transactional and throws, so the interceptor marks the transaction
 * it runs in rollback-only. Only while a test turns it on.
 */
@ApplicationScoped
public class TransactionalThrowingExporter implements Exporter {

  private volatile boolean failing;

  /** Turns the failure on or off. */
  public void failing(boolean on) {
    failing = on;
  }

  @Override
  public String format() {
    return "tx-broken";
  }

  @Override
  public String mediaType() {
    return "text/plain";
  }

  @Override
  @Transactional
  public String export(UUID timetableId) {
    if (failing) {
      throw new IllegalStateException("this transactional exporter fails");
    }
    return "not failing";
  }
}
