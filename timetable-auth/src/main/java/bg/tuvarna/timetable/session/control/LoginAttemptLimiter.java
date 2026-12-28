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
 * Limits repeated failed logins (tickets 24 and 352). Failures are counted per user name, per user
 * name together with the client address, and per client address, each within {@code window}.
 *
 * <ul>
 *   <li>{@code maxPerUser} failures of one name from one address, or {@code maxPerAddress} failures
 *       from one address, refuse further logins from that address before Keycloak is asked, until
 *       the oldest failure leaves the window.
 *   <li>{@code maxPerUser} failures of one name from any addresses <em>lock the name</em>: a login
 *       from another address is still checked by Keycloak, but only an administrator gets in
 *       ({@link Attempt#nameLocked()}); for everybody else the answer stays {@code 429}, as before
 *       the ticket. The service cannot know the roles of a name before Keycloak answered, so the
 *       lock is applied after the answer, and wrong guesses of somebody else never keep an
 *       administrator out.
 * </ul>
 *
 * <p>Unknown and known user names count the same, so the limit tells nothing about which accounts
 * exist. State lives in memory: one instance of the service, restarted state is acceptable.
 *
 * <p>A login first takes a slot with {@link #attempt}: the check and the count happen under one
 * lock, before Keycloak is asked, so a burst of parallel guesses cannot pass the check together. A
 * successful login gives the slot back ({@link #succeeded}), as does a login Keycloak could not
 * answer ({@link #abandoned}); a failed one, and one refused because the name is locked, keeps it.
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
   * @param refusedFor the wait when the check refused the login before Keycloak is asked
   * @param lockedFor the wait of the name's lock when the name was locked as the slot was taken;
   *     then only an administrator may get in, and the failure counted for the address only
   */
  public record Attempt(
      String username,
      String address,
      @Nullable Instant at,
      Optional<Duration> refusedFor,
      Optional<Duration> lockedFor) {

    public boolean refused() {
      return refusedFor.isPresent();
    }

    /** The name had too many failures: only an administrator's right password gets in. */
    public boolean nameLocked() {
      return lockedFor.isPresent();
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
      return new Attempt(username, address, null, wait, Optional.empty());
    }
    Optional<Duration> locked = blocked(userKey(username), maxPerUser, now);
    count(username, address, now, locked.isEmpty());
    return new Attempt(username, address, now, Optional.empty(), locked);
  }

  /**
   * The login succeeded: the user's failures are cleared and the address gets its slot back. When
   * the name was locked, call this only for an administrator; anybody else keeps the slot.
   */
  public synchronized void succeeded(Attempt attempt) {
    failures.remove(userKey(attempt.username()));
    failures.remove(pairKey(attempt.username(), attempt.address()));
    giveBack(addressKey(attempt.address()), attempt.at());
  }

  /** The login got no answer (Keycloak unavailable): it counts for no key. */
  public synchronized void abandoned(Attempt attempt) {
    if (!attempt.nameLocked()) {
      giveBack(userKey(attempt.username()), attempt.at());
    }
    giveBack(pairKey(attempt.username(), attempt.address()), attempt.at());
    giveBack(addressKey(attempt.address()), attempt.at());
  }

  /**
   * How long a login of this name from this address is refused before Keycloak is asked, or empty
   * when it may be tried now.
   */
  public synchronized Optional<Duration> retryAfter(String username, String address) {
    return retryAfter(username, address, clock.instant());
  }

  /**
   * How long the name stays locked, so that from any address only an administrator gets in, or
   * empty when it is not locked.
   */
  public synchronized Optional<Duration> lockedFor(String username) {
    return blocked(userKey(username), maxPerUser, clock.instant());
  }

  private Optional<Duration> retryAfter(String username, String address, Instant now) {
    Optional<Duration> byPair = blocked(pairKey(username, address), maxPerUser, now);
    Optional<Duration> byAddress = blocked(addressKey(address), maxPerAddress, now);
    if (byPair.isPresent() && byAddress.isPresent()) {
      return Optional.of(max(byPair.get(), byAddress.get()));
    }
    return byPair.isPresent() ? byPair : byAddress;
  }

  /** Counts one failed login for the user name and the address. */
  public synchronized void failed(String username, String address) {
    count(username, address, clock.instant(), true);
  }

  /** Forgets every failure. */
  public synchronized void reset() {
    failures.clear();
  }

  synchronized int trackedKeys() {
    return failures.size();
  }

  private void count(String username, String address, Instant now, boolean forUser) {
    if (failures.size() > SWEEP_THRESHOLD) {
      sweep(now);
    }
    if (forUser) {
      record(userKey(username), now);
    }
    record(pairKey(username, address), now);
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

  private static String pairKey(String username, String address) {
    return "pair:" + address + " " + username.trim().toLowerCase(Locale.ROOT);
  }

  private static String addressKey(String address) {
    return "address:" + address;
  }
}
