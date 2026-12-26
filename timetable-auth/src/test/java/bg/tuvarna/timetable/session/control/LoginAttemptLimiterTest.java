package bg.tuvarna.timetable.session.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class LoginAttemptLimiterTest {

  private static final Duration WINDOW = Duration.ofMinutes(15);

  /** A clock the test moves by hand. */
  private static final class Hand extends Clock {
    Instant now = Instant.parse("2026-12-26T08:00:00Z");

    @Override
    public java.time.ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  private final Hand clock = new Hand();
  private final LoginAttemptLimiter limiter = new LoginAttemptLimiter(clock, 3, 5, WINDOW);

  @Test
  void a_login_may_be_tried_until_the_user_has_too_many_failures() {
    limiter.failed("ana", "10.0.0.1");
    limiter.failed("ana", "10.0.0.1");
    assertThat(limiter.retryAfter("ana", "10.0.0.1")).isEmpty();

    limiter.failed("ana", "10.0.0.1");

    assertThat(limiter.retryAfter("ana", "10.0.0.1")).contains(WINDOW);
  }

  @Test
  void the_user_name_counts_without_case_and_surrounding_spaces_from_any_address() {
    limiter.failed("Ana", "10.0.0.1");
    limiter.failed(" ana", "10.0.0.2");
    limiter.failed("ANA ", "10.0.0.3");

    assertThat(limiter.retryAfter("ana", "10.0.0.4")).isPresent();
    assertThat(limiter.retryAfter("bob", "10.0.0.4")).isEmpty();
  }

  @Test
  void the_wait_ends_when_the_oldest_failure_leaves_the_window() {
    limiter.failed("ana", "a");
    clock.now = clock.now.plusSeconds(60);
    limiter.failed("ana", "a");
    limiter.failed("ana", "a");

    clock.now = clock.now.plusSeconds(60);
    assertThat(limiter.retryAfter("ana", "a")).contains(WINDOW.minusSeconds(120));

    clock.now = clock.now.plus(WINDOW).minusSeconds(120);
    assertThat(limiter.retryAfter("ana", "a")).isEmpty();
  }

  @Test
  void one_address_trying_many_names_is_limited_too() {
    for (int i = 0; i < 5; i++) {
      limiter.failed("user" + i, "10.0.0.9");
    }

    assertThat(limiter.retryAfter("someone-else", "10.0.0.9")).contains(WINDOW);
    assertThat(limiter.retryAfter("someone-else", "10.0.0.8")).isEmpty();
  }

  @Test
  void when_both_limits_hold_the_longer_wait_is_returned() {
    limiter.failed("x1", "addr");
    limiter.failed("x2", "addr");
    clock.now = clock.now.plusSeconds(100);
    for (int i = 0; i < 3; i++) {
      limiter.failed("ana", "addr");
    }

    assertThat(limiter.retryAfter("ana", "addr")).contains(WINDOW);
    clock.now = clock.now.plusSeconds(1);
    assertThat(limiter.retryAfter("ana", "addr")).contains(WINDOW.minusSeconds(1));
  }

  @Test
  void when_only_the_address_limit_holds_its_wait_is_returned() {
    for (int i = 0; i < 5; i++) {
      limiter.failed("u" + i, "addr");
      clock.now = clock.now.plusSeconds(10);
    }
    limiter.failed("ana", "other");

    assertThat(limiter.retryAfter("ana", "addr")).contains(WINDOW.minusSeconds(50));
  }

  @Test
  void a_successful_login_clears_the_user_but_not_the_address() {
    for (int i = 0; i < 3; i++) {
      limiter.failed("ana", "addr");
    }
    limiter.failed("bob", "addr");
    limiter.failed("cid", "addr");

    limiter.succeeded("ANA");

    assertThat(limiter.retryAfter("ana", "fresh")).isEmpty();
    assertThat(limiter.retryAfter("dan", "addr")).isPresent();
  }

  @Test
  void reset_forgets_everything() {
    for (int i = 0; i < 5; i++) {
      limiter.failed("ana", "addr");
    }

    limiter.reset();

    assertThat(limiter.retryAfter("ana", "addr")).isEmpty();
    assertThat(limiter.trackedKeys()).isZero();
  }

  @Test
  void expired_keys_are_swept_once_many_are_tracked() {
    for (int i = 0; i <= LoginAttemptLimiter.SWEEP_THRESHOLD / 2; i++) {
      limiter.failed("user" + i, "addr" + i);
    }
    assertThat(limiter.trackedKeys()).isGreaterThan(LoginAttemptLimiter.SWEEP_THRESHOLD);

    clock.now = clock.now.plus(WINDOW);
    limiter.failed("late", "late-addr");

    assertThat(limiter.trackedKeys()).isEqualTo(2);
  }

  @Test
  void limits_and_window_must_be_positive() {
    assertThatThrownBy(() -> new LoginAttemptLimiter(clock, 0, 5, WINDOW))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new LoginAttemptLimiter(clock, 3, 0, WINDOW))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new LoginAttemptLimiter(clock, 3, 5, Duration.ZERO))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new LoginAttemptLimiter(clock, 3, 5, Duration.ofSeconds(-1)))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void the_config_constructor_uses_the_system_clock() {
    LoginAttemptLimiter configured = new LoginAttemptLimiter(1, 1, WINDOW);
    configured.failed("ana", "addr");
    assertThat(configured.retryAfter("ana", "other")).isPresent();
  }
}
