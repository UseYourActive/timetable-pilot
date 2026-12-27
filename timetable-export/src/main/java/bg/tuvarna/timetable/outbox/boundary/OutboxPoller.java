package bg.tuvarna.timetable.outbox.boundary;

import bg.tuvarna.timetable.export.control.ExportMetrics;
import bg.tuvarna.timetable.outbox.control.OutboxClaimer;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;

/** Looks for new outbox events every few seconds and handles all that are waiting (ADR 0009). */
@ApplicationScoped
public class OutboxPoller {

  private final OutboxClaimer claimer;
  private final ExportMetrics metrics;

  public OutboxPoller(OutboxClaimer claimer, ExportMetrics metrics) {
    this.claimer = claimer;
    this.metrics = metrics;
  }

  /** Runs on a timer; one run at a time per instance. */
  @Scheduled(
      every = "${timetable.export.poll-interval:2s}",
      concurrentExecution = Scheduled.ConcurrentExecution.SKIP)
  void tick() {
    poll();
  }

  /**
   * Handles waiting events until none is left.
   *
   * @return how many this call handled
   */
  public int poll() {
    // The age as it is before this poll handles anything: how long the oldest export waited.
    metrics.oldestWaiting(
        claimer
            .oldestWaiting()
            .map(oldest -> Duration.between(oldest, OffsetDateTime.now(ZoneOffset.UTC)))
            .orElse(Duration.ZERO));
    int handled = 0;
    while (claimer.handleNext().isPresent()) {
      handled++;
    }
    return handled;
  }
}
