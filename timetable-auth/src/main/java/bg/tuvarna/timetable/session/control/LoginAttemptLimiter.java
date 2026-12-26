package bg.tuvarna.timetable.session.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * Limits repeated failed logins (ticket 24): after {@code maxPerUser} failures for one user name,
 * or {@code maxPerAddress} failures from one client address, within {@code window}, further logins
 * are refused until the oldest failure leaves the window. Counting by user name protects one
 * account from guessing; counting by address slows one client trying many names. Unknown and known
 * user names count the same, so the limit tells nothing about which accounts exist. State lives in
 * memory: one instance of the service, restarted state is acceptable (Keycloak's own brute-force
 * detection stays on behind it).
 */
@ApplicationScoped
public class LoginAttemptLimiter {

  /** Above this many tracked keys, expired ones are swept on the next failure. */
  static final int SWEEP_THRESHOLD = 10_000;

  private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();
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
   * How long the caller must wait before the next login, or empty when a login may be tried now.
   */
  public Optional<Duration> retryAfter(String username, String address) {
    Instant now = clock.instant();
    Optional<Duration> byUser = blocked(userKey(username), maxPerUser, now);
    Optional<Duration> byAddress = blocked(addressKey(address), maxPerAddress, now);
    if (byUser.isPresent() && byAddress.isPresent()) {
      return Optional.of(max(byUser.get(), byAddress.get()));
    }
    return byUser.isPresent() ? byUser : byAddress;
  }

  /** Counts one failed login for the user name and the address. */
  public void failed(String username, String address) {
    Instant now = clock.instant();
    if (failures.size() > SWEEP_THRESHOLD) {
      sweep(now);
    }
    record(userKey(username), now);
    record(addressKey(address), now);
  }

  /** A successful login clears the failures of the user name (not of the address). */
  public void succeeded(String username) {
    failures.remove(userKey(username));
  }

  /** Forgets every failure. */
  public void reset() {
    failures.clear();
  }

  int trackedKeys() {
    return failures.size();
  }

  private Optional<Duration> blocked(String key, int max, Instant now) {
    Deque<Instant> times = failures.get(key);
    if (times == null) {
      return Optional.empty();
    }
    synchronized (times) {
      prune(times, now);
      if (times.size() < max) {
        return Optional.empty();
      }
      Instant oldest = times.peekFirst();
      return Optional.of(Duration.between(now, oldest.plus(window)));
    }
  }

  private void record(String key, Instant now) {
    Deque<Instant> times = failures.computeIfAbsent(key, k -> new ArrayDeque<>());
    synchronized (times) {
      prune(times, now);
      times.addLast(now);
    }
  }

  private void sweep(Instant now) {
    failures
        .entrySet()
        .removeIf(e -> {
          synchronized (e.getValue()) {
            prune(e.getValue(), now);
            return e.getValue().isEmpty();
          }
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
