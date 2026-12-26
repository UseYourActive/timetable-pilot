package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.UUID;

/**
 * A test format that is itself transactional and throws, so the interceptor marks the transaction
 * it runs in rollback-only.
 */
@ApplicationScoped
public class TransactionalThrowingExporter implements Exporter {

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
    throw new IllegalStateException("this transactional exporter always fails");
  }
}
