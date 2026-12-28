package bg.tuvarna.timetable.datasets.control;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.Duration;

/**
 * The numbers of the import (#312, table in docs/architecture/08-concepts.md): imports by outcome,
 * their duration and the rows that were not read as they are (one per reading warning).
 */
@ApplicationScoped
public class ImportMetrics {

  private final MeterRegistry registry;

  public ImportMetrics(MeterRegistry registry) {
    this.registry = registry;
  }

  /** Numbers that go nowhere, for tests. */
  public static ImportMetrics unregistered() {
    return new ImportMetrics(new SimpleMeterRegistry());
  }

  /** An import was stored; {@code rejectedRows} rows of it were skipped or read with a guess. */
  public void accepted(Duration duration, int rejectedRows) {
    record("accepted", duration);
    Counter.builder("timetable.import.rejected.rows")
        .description(
            "Warnings of stored imports: rows skipped or read with an assumption, impossible input")
        .register(registry)
        .increment(rejectedRows);
  }

  /** A whole document was refused. */
  public void rejected(Duration duration) {
    record("rejected", duration);
  }

  private void record(String outcome, Duration duration) {
    Counter.builder("timetable.import")
        .description("Imports of a perfokarta export by outcome")
        .tag("outcome", outcome)
        .register(registry)
        .increment();
    Timer.builder("timetable.import.duration")
        .description("Duration of reading and storing an import")
        .tag("outcome", outcome)
        .register(registry)
        .record(duration);
  }
}
