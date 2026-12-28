package bg.tuvarna.timetable.export.control;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

/**
 * The numbers of the exports (#312, table in docs/architecture/08-concepts.md): duration and
 * failures per format, and the age of the oldest event that waits for an export. The format is the
 * fixed name of an exporter, never a timetable id.
 */
@ApplicationScoped
public class ExportMetrics {

  static final String DURATION = "timetable.export.duration";
  static final String FAILURES = "timetable.export.failures";
  static final String OLDEST = "timetable.export.oldest.waiting.seconds";

  private final MeterRegistry registry;
  private final AtomicLong oldestWaitingSeconds = new AtomicLong();

  public ExportMetrics(MeterRegistry registry) {
    this.registry = registry;
    Gauge.builder(OLDEST, oldestWaitingSeconds, AtomicLong::doubleValue)
        .description("Age of the oldest pending outbox event when the poller last looked")
        .register(registry);
  }

  /** Runs one export of a format and records its duration; a failure is counted and thrown on. */
  public void record(String format, Runnable export) {
    record(
        format,
        () -> {
          export.run();
          return null;
        });
  }

  private <T> T record(String format, Supplier<T> export) {
    long start = System.nanoTime();
    String outcome = "failed";
    try {
      T result = export.get();
      outcome = "succeeded";
      return result;
    } catch (RuntimeException e) {
      Counter.builder(FAILURES)
          .description("Exports that failed, per format")
          .tag("format", format)
          .register(registry)
          .increment();
      throw e;
    } finally {
      Timer.builder(DURATION)
          .description("Duration of building and storing the files of one format for one run")
          .tag("format", format)
          .tag("outcome", outcome)
          .register(registry)
          .record(Duration.ofNanos(System.nanoTime() - start));
    }
  }

  /** The age of the oldest waiting event; zero when none waits. */
  public void oldestWaiting(Duration age) {
    oldestWaitingSeconds.set(Math.max(0, age.toSeconds()));
  }
}
