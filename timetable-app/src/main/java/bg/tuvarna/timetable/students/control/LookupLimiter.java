package bg.tuvarna.timetable.students.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * Slows down trying out faculty numbers (ticket #42): at most a fixed number of lookups per client
 * address in each window, counted for every lookup, found or not, so the limit says nothing about
 * which numbers exist.
 */
@ApplicationScoped
public class LookupLimiter {

  /** Above this many tracked addresses, ended windows are dropped. */
  private static final int TRACKED = 10_000;

  private final int limit;
  private final Duration window;
  private final Clock clock;
  private final Map<String, Window> windows = new ConcurrentHashMap<>();

  @Inject
  public LookupLimiter(
      @ConfigProperty(name = "timetable.students.lookups-per-window", defaultValue = "30")
          int limit,
      @ConfigProperty(name = "timetable.students.lookup-window", defaultValue = "PT1M")
          Duration window) {
    this(limit, window, Clock.systemUTC());
  }

  public LookupLimiter(int limit, Duration window, Clock clock) {
    this.limit = limit;
    this.window = window;
    this.clock = clock;
  }

  private record Window(Instant start, int count) {}

  /**
   * Counts one lookup of a client.
   *
   * @return 0 when it is allowed, otherwise the seconds until the client may try again
   */
  public long acquire(String client) {
    Instant now = clock.instant();
    if (windows.size() > TRACKED) {
      windows.values().removeIf(w -> !now.isBefore(w.start().plus(window)));
    }
    Window current =
        windows.compute(
            client,
            (key, w) ->
                w == null || !now.isBefore(w.start().plus(window))
                    ? new Window(now, 1)
                    : new Window(w.start(), w.count() + 1));
    if (current.count() <= limit) {
      return 0;
    }
    return Math.max(1, Duration.between(now, current.start().plus(window)).toSeconds() + 1);
  }

  /** How many client addresses are tracked now. */
  int tracked() {
    return windows.size();
  }

  /** Forgets every client; for tests that share one server. */
  public void reset() {
    windows.clear();
  }
}
