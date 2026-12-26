package bg.tuvarna.timetable.outbox.boundary;

import bg.tuvarna.timetable.outbox.control.OutboxClaimer;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;

/** Looks for new outbox events every few seconds and handles all that are waiting (ADR 0009). */
@ApplicationScoped
public class OutboxPoller {

  private final OutboxClaimer claimer;

  public OutboxPoller(OutboxClaimer claimer) {
    this.claimer = claimer;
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
    int handled = 0;
    while (claimer.handleNext().isPresent()) {
      handled++;
    }
    return handled;
  }
}
