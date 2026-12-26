package bg.tuvarna.timetable.session.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;

/**
 * Limits repeated failed logins (ticket 24): after {@code maxPerUser} failures for one user name,
 * or {@code maxPerAddress} failures from one client address, within {@code window}, further logins
 * are refused until the oldest failure leaves the window. Counting by user name protects one
 * account from guessing; counting by address slows one client trying many names. Unknown and known
 * user names count the same, so the limit tells nothing about which accounts exist. State lives in
 * memory: one instance of the service, restarted state is acceptable (Keycloak's own brute-force
 * detection stays on behind it).
 *
 * <p>A login first takes a slot with {@link #attempt}: the check and the count happen under one
 * lock, before Keycloak is asked, so a burst of parallel guesses cannot pass the check together. A
 * successful login gives the slot back ({@link #succeeded}), as does a login Keycloak could not
 * answer ({@link #abandoned}); a failed one keeps it.
 */
@ApplicationScoped
public class LoginAttemptLimiter {

  /** Above this many tracked keys, expired ones are swept on the next failure. */
  static final int SWEEP_THRESHOLD = 10_000;

  private final Map<String, Deque<Instant>> failures = new HashMap<>();
  private final Clock clock;
  private final int maxPerUser;
  private final int maxPerAddress;
  private final Duration window;

  @Inject
  public LoginAttemptLimiter(
      @ConfigProperty(name = "timetable.auth.limit.max-per-user", defaultValue = "5")
          int maxPerUser,
      @ConfigProperty(name = "timetable.auth.limit.max-per-address", defaultValue = "20")
          int maxPerAddress,
      @ConfigProperty(name = "timetable.auth.limit.window", defaultValue = "PT15M")
          Duration window) {
    this(Clock.systemUTC(), maxPerUser, maxPerAddress, window);
  }

  LoginAttemptLimiter(Clock clock, int maxPerUser, int maxPerAddress, Duration window) {
    if (maxPerUser < 1 || maxPerAddress < 1 || window.isNegative() || window.isZero()) {
      throw new IllegalArgumentException("limits and window must be positive");
    }
    this.clock = clock;
    this.maxPerUser = maxPerUser;
    this.maxPerAddress = maxPerAddress;
    this.window = window;
  }

  /**
   * One login that took a slot, or was refused for {@code refusedFor}.
   *
   * @param at when the slot was taken; null when refused
   */
  public record Attempt(
      String username, String address, @Nullable Instant at, Optional<Duration> refusedFor) {

    public boolean refused() {
      return refusedFor.isPresent();
    }
  }

  /**
   * Checks the limits and, when they allow a login, counts it as a failure until {@link #succeeded}
   * or {@link #abandoned} gives the slot back. Check and count are one step.
   */
  public synchronized Attempt attempt(String username, String address) {
    Instant now = clock.instant();
    Optional<Duration> wait = retryAfter(username, address, now);
    if (wait.isPresent()) {
      return new Attempt(username, address, null, wait);
    }
    count(username, address, now);
    return new Attempt(username, address, now, Optional.empty());
  }

  /** The login succeeded: the user's failures are cleared and the address gets its slot back. */
  public synchronized void succeeded(Attempt attempt) {
    failures.remove(userKey(attempt.username()));
    giveBack(addressKey(attempt.address()), attempt.at());
  }

  /** The login got no answer (Keycloak unavailable): it counts for neither key. */
  public synchronized void abandoned(Attempt attempt) {
    giveBack(userKey(attempt.username()), attempt.at());
    giveBack(addressKey(attempt.address()), attempt.at());
  }

  /**
   * How long the caller must wait before the next login, or empty when a login may be tried now.
   */
  public synchronized Optional<Duration> retryAfter(String username, String address) {
    return retryAfter(username, address, clock.instant());
  }

  private Optional<Duration> retryAfter(String username, String address, Instant now) {
    Optional<Duration> byUser = blocked(userKey(username), maxPerUser, now);
    Optional<Duration> byAddress = blocked(addressKey(address), maxPerAddress, now);
    if (byUser.isPresent() && byAddress.isPresent()) {
      return Optional.of(max(byUser.get(), byAddress.get()));
    }
    return byUser.isPresent() ? byUser : byAddress;
  }

  /** Counts one failed login for the user name and the address. */
  public synchronized void failed(String username, String address) {
    count(username, address, clock.instant());
  }

  /** Forgets every failure. */
  public synchronized void reset() {
    failures.clear();
  }

  synchronized int trackedKeys() {
    return failures.size();
  }

  private void count(String username, String address, Instant now) {
    if (failures.size() > SWEEP_THRESHOLD) {
      sweep(now);
    }
    record(userKey(username), now);
    record(addressKey(address), now);
  }

  private void giveBack(String key, @Nullable Instant at) {
    Deque<Instant> times = failures.get(key);
    if (at == null || times == null) {
      return;
    }
    times.removeLastOccurrence(at);
    if (times.isEmpty()) {
      failures.remove(key);
    }
  }

  private Optional<Duration> blocked(String key, int max, Instant now) {
    Deque<Instant> times = failures.get(key);
    if (times == null) {
      return Optional.empty();
    }
    prune(times, now);
    if (times.size() < max) {
      return Optional.empty();
    }
    Instant oldest = times.peekFirst();
    return Optional.of(Duration.between(now, oldest.plus(window)));
  }

  private void record(String key, Instant now) {
    Deque<Instant> times = failures.computeIfAbsent(key, k -> new ArrayDeque<>());
    prune(times, now);
    times.addLast(now);
  }

  private void sweep(Instant now) {
    failures
        .entrySet()
        .removeIf(e -> {
          prune(e.getValue(), now);
          return e.getValue().isEmpty();
        });
  }

  private void prune(Deque<Instant> times, Instant now) {
    Instant start = now.minus(window);
    while (!times.isEmpty() && !times.peekFirst().isAfter(start)) {
      times.removeFirst();
    }
  }

  private static Duration max(Duration a, Duration b) {
    return a.compareTo(b) >= 0 ? a : b;
  }

  private static String userKey(String username) {
    return "user:" + username.trim().toLowerCase(Locale.ROOT);
  }

  private static String addressKey(String address) {
    return "address:" + address;
  }
}
