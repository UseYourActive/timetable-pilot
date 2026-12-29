package bg.tuvarna.timetable.outbox.control;

import jakarta.enterprise.context.ApplicationScoped;
import java.time.Duration;
import java.util.Optional;

/** Decides how long a failed event waits for its next try, and when it is given up. */
@ApplicationScoped
public class RetryPolicy {

  private final RetryConfig config;

  public RetryPolicy(RetryConfig config) {
    this.config = config;
  }

  /** The highest number of tries of one event. */
  public int maxTries() {
    return config.maxTries();
  }

  /**
   * The wait before the next try.
   *
   * @param failedTries how many tries of the event have failed, at least 1
   * @return the wait, doubled with every failed try up to the longest one; empty when no try is
   *     left
   */
  public Optional<Duration> waitAfter(int failedTries) {
    if (failedTries >= config.maxTries()) {
      return Optional.empty();
    }
    Duration wait = config.firstWait();
    for (int i = 1; i < failedTries && wait.compareTo(config.maxWait()) < 0; i++) {
      wait = wait.multipliedBy(2);
    }
    return Optional.of(wait.compareTo(config.maxWait()) < 0 ? wait : config.maxWait());
  }
}
