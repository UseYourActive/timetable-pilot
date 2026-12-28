package bg.tuvarna.timetable.requests.entity;

import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.jboss.logging.MDC;
import org.jspecify.annotations.Nullable;

/**
 * The number of one request or planning run (ticket #314; the same rules as in the server):
 * accepted from the header {@link #HEADER} or created at the entrance, kept in the log context
 * under {@link #MDC_KEY}, passed on to the other services and through the outbox event, and
 * returned to the client.
 */
public final class RequestNumber {

  /** The header that carries the number in both directions. */
  public static final String HEADER = "X-Request-Id";

  /** The key of the number in the log context (MDC); JSON logs show it as {@code mdc.requestId}. */
  public static final String MDC_KEY = "requestId";

  /** The longest number accepted from outside; a UUID has 36 characters. */
  public static final int MAX_LENGTH = 64;

  /**
   * Letters, digits, dot, dash and underscore, 8 to 64 of them: nothing a log line could break on.
   */
  private static final Pattern SAFE = Pattern.compile("[A-Za-z0-9._-]{8," + MAX_LENGTH + "}");

  private RequestNumber() {}

  /** The number sent by a visitor when it has a safe format and length, else empty. */
  public static Optional<String> accepted(@Nullable String sent) {
    return sent != null && SAFE.matcher(sent).matches() ? Optional.of(sent) : Optional.empty();
  }

  /** The number sent when it is safe, else a new one. */
  public static String of(@Nullable String sent) {
    return accepted(sent).orElseGet(RequestNumber::create);
  }

  /** A new number. */
  public static String create() {
    return UUID.randomUUID().toString();
  }

  /** The number of the current request or run, null outside of one. */
  public static @Nullable String current() {
    Object value = MDC.get(MDC_KEY);
    return value == null ? null : value.toString();
  }

  /** Runs a step of another thread (a solver run) under the number it was started with. */
  public static void within(@Nullable String number, Runnable step) {
    within(
        number,
        () -> {
          step.run();
          return null;
        });
  }

  /** Computes a value under a number and restores the context afterwards. */
  public static <T> T within(@Nullable String number, Supplier<T> step) {
    Object before = MDC.get(MDC_KEY);
    if (number == null) {
      MDC.remove(MDC_KEY);
    } else {
      MDC.put(MDC_KEY, number);
    }
    try {
      return step.get();
    } finally {
      if (before == null) {
        MDC.remove(MDC_KEY);
      } else {
        MDC.put(MDC_KEY, before);
      }
    }
  }
}
