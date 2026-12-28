package bg.tuvarna.timetable.session.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.session.control.LoginAttemptLimiter.Attempt;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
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

    assertThat(limiter.lockedFor("ana")).contains(WINDOW);
    assertThat(limiter.lockedFor("bob")).isEmpty();
    assertThat(limiter.retryAfter("ana", "10.0.0.4")).isEmpty();
  }

  @Test
  void the_name_and_address_pair_counts_without_case_and_surrounding_spaces() {
    limiter.failed("Ana", "10.0.0.1");
    limiter.failed(" ana", "10.0.0.1");
    limiter.failed("ANA ", "10.0.0.1");

    assertThat(limiter.retryAfter("ana", "10.0.0.1")).contains(WINDOW);
    assertThat(limiter.retryAfter("bob", "10.0.0.1")).isEmpty();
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
  void a_successful_login_clears_the_user_but_keeps_the_other_failures_of_the_address() {
    limiter.failed("ana", "addr");
    limiter.failed("ana", "addr");
    limiter.failed("bob", "addr");
    limiter.failed("cid", "addr");
    Attempt attempt = limiter.attempt("ANA", "addr");
    assertThat(attempt.refused()).isFalse();
    assertThat(limiter.retryAfter("dan", "addr")).isPresent();

    limiter.succeeded(attempt);

    assertThat(limiter.retryAfter("ana", "fresh")).isEmpty();
    assertThat(limiter.lockedFor("ana")).isEmpty();
    assertThat(limiter.retryAfter("ana", "addr")).isEmpty();
    limiter.failed("dan", "addr");
    assertThat(limiter.retryAfter("eve", "addr")).isPresent();
  }

  @Test
  void an_attempt_counts_as_a_failure_until_it_succeeds() {
    for (int i = 0; i < 3; i++) {
      Attempt attempt = limiter.attempt("ana", "addr");
      assertThat(attempt.refused()).isFalse();
      assertThat(attempt.nameLocked()).isFalse();
    }

    Attempt refused = limiter.attempt("ana", "addr");

    assertThat(refused.refused()).isTrue();
    assertThat(refused.refusedFor()).contains(WINDOW);
    assertThat(refused.at()).isNull();
  }

  @Test
  void attempts_from_other_addresses_lock_the_name_without_refusing_the_check() {
    for (int i = 0; i < 3; i++) {
      assertThat(limiter.attempt("ana", "addr" + i).refused()).isFalse();
    }
    clock.now = clock.now.plusSeconds(30);

    Attempt locked = limiter.attempt("ana", "addr9");

    assertThat(locked.refused()).isFalse();
    assertThat(locked.at()).isEqualTo(clock.now);
    assertThat(locked.nameLocked()).isTrue();
    assertThat(locked.lockedFor()).contains(WINDOW.minusSeconds(30));
  }

  @Test
  void a_refused_attempt_counts_nothing_more() {
    for (int i = 0; i < 3; i++) {
      limiter.failed("ana", "addr");
    }

    limiter.attempt("ana", "addr");
    limiter.attempt("ana", "addr");

    limiter.failed("bob", "addr");
    assertThat(limiter.retryAfter("cid", "addr")).isEmpty();
  }

  @Test
  void an_abandoned_attempt_counts_for_neither_the_user_nor_the_address() {
    limiter.failed("ana", "addr");
    limiter.failed("ana", "addr");
    Attempt attempt = limiter.attempt("ana", "addr");
    assertThat(limiter.lockedFor("ana")).isPresent();
    assertThat(limiter.retryAfter("ana", "addr")).isPresent();

    limiter.abandoned(attempt);

    assertThat(limiter.lockedFor("ana")).isEmpty();
    assertThat(limiter.retryAfter("ana", "addr")).isEmpty();
    assertThat(limiter.trackedKeys()).isEqualTo(3);
  }

  @Test
  void an_abandoned_attempt_on_a_locked_name_keeps_the_failures_of_the_name() {
    for (int i = 0; i < 3; i++) {
      limiter.failed("ana", "a" + i);
    }
    Attempt locked = limiter.attempt("ana", "addr");

    limiter.abandoned(locked);

    assertThat(limiter.lockedFor("ana")).contains(WINDOW);
    assertThat(limiter.trackedKeys()).isEqualTo(7);
  }

  @Test
  void giving_back_the_last_slot_forgets_the_key() {
    Attempt attempt = limiter.attempt("ana", "addr");

    limiter.abandoned(attempt);
    limiter.abandoned(attempt);
    limiter.succeeded(limiter.attempt("bob", "addr"));

    assertThat(limiter.trackedKeys()).isZero();
  }

  @Test
  void parallel_attempts_never_pass_the_limit_together() throws Exception {
    int threads = 64;
    ExecutorService pool = Executors.newFixedThreadPool(16);
    CountDownLatch start = new CountDownLatch(1);
    List<Future<Boolean>> results = new ArrayList<>();
    for (int i = 0; i < threads; i++) {
      results.add(
          pool.submit(() -> {
            start.await();
            return !limiter.attempt("ana", "addr").refused();
          }));
    }
    start.countDown();
    int allowed = 0;
    for (Future<Boolean> result : results) {
      allowed += result.get(10, TimeUnit.SECONDS) ? 1 : 0;
    }
    pool.shutdown();

    assertThat(allowed).isEqualTo(3);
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

    assertThat(limiter.trackedKeys()).isEqualTo(3);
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
    assertThat(configured.lockedFor("ana")).isPresent();
    assertThat(configured.retryAfter("ana", "addr")).isPresent();
  }

  // Ticket 352: the acceptance criteria, with the production limits (5 per name, 20 per address).

  private final LoginAttemptLimiter production = new LoginAttemptLimiter(clock, 5, 20, WINDOW);

  @Test
  void after_5_failures_from_address_a_a_login_from_address_b_is_still_checked_by_keycloak() {
    for (int i = 0; i < 5; i++) {
      production.failed("admin.dev", "10.0.0.1");
    }

    Attempt fromB = production.attempt("admin.dev", "10.0.0.2");

    assertThat(fromB.refused()).isFalse();
    assertThat(fromB.nameLocked()).isTrue();
    production.succeeded(fromB);
    assertThat(production.lockedFor("admin.dev")).isEmpty();
    assertThat(production.attempt("admin.dev", "10.0.0.2").nameLocked()).isFalse();
  }

  @Test
  void after_5_failures_from_address_a_address_a_is_refused_for_the_window() {
    for (int i = 0; i < 5; i++) {
      assertThat(production.attempt("admin.dev", "10.0.0.1").refused()).isFalse();
    }
    clock.now = clock.now.plusSeconds(10);

    Attempt again = production.attempt("admin.dev", "10.0.0.1");

    assertThat(again.refused()).isTrue();
    assertThat(again.refusedFor()).contains(WINDOW.minusSeconds(10));
    assertThat(production.retryAfter("admin.dev", "10.0.0.1")).contains(WINDOW.minusSeconds(10));
  }

  @Test
  void five_failures_lock_the_name_for_15_minutes_from_every_address() {
    for (int i = 0; i < 5; i++) {
      production.failed("staff.dev", "10.0.0.1");
    }

    for (int i = 2; i < 30; i++) {
      Attempt attempt = production.attempt("staff.dev", "10.0.0." + i);
      assertThat(attempt.nameLocked()).isTrue();
      assertThat(attempt.lockedFor()).contains(WINDOW);
    }
    clock.now = clock.now.plus(WINDOW).minusSeconds(1);
    assertThat(production.lockedFor("staff.dev")).contains(Duration.ofSeconds(1));
    clock.now = clock.now.plusSeconds(1);
    assertThat(production.lockedFor("staff.dev")).isEmpty();
    assertThat(production.attempt("staff.dev", "10.0.0.99").nameLocked()).isFalse();
  }

  @Test
  void attempts_on_a_locked_name_do_not_lengthen_the_lock() {
    for (int i = 0; i < 5; i++) {
      production.failed("staff.dev", "10.0.0.1");
    }
    clock.now = clock.now.plusSeconds(60);
    production.attempt("staff.dev", "10.0.0.2");
    production.attempt("staff.dev", "10.0.0.3");

    clock.now = clock.now.plus(WINDOW).minusSeconds(60);

    assertThat(production.lockedFor("staff.dev")).isEmpty();
  }

  @Test
  void a_refused_right_password_on_a_locked_name_still_counts_for_the_address() {
    for (int i = 0; i < 5; i++) {
      production.failed("staff.dev", "10.0.0.1");
    }
    for (int i = 0; i < 5; i++) {
      // wrong or right password: a locked name keeps the slot either way
      assertThat(production.attempt("staff.dev", "10.0.0.2").refused()).isFalse();
    }

    assertThat(production.attempt("staff.dev", "10.0.0.2").refused()).isTrue();
  }

  @Test
  void after_40_failures_from_different_addresses_a_new_address_may_still_try() {
    for (int i = 0; i < 40; i++) {
      Attempt attempt = production.attempt("admin.dev", "10.1.0." + i);
      assertThat(attempt.refused()).isFalse();
    }
    for (int a = 0; a < 8; a++) {
      for (int i = 0; i < 5; i++) {
        production.failed("admin.dev", "10.2.0." + a);
      }
    }

    Attempt fresh = production.attempt("admin.dev", "10.3.0.1");

    assertThat(fresh.refused()).isFalse();
    assertThat(fresh.nameLocked()).isTrue();
  }

  @Test
  void from_one_address_an_administrator_staff_and_an_unknown_name_get_the_same_answers() {
    List<String> answers = new ArrayList<>();
    for (String name : List.of("admin.dev", "staff.dev", "nobody.test")) {
      LoginAttemptLimiter fresh = new LoginAttemptLimiter(clock, 5, 20, WINDOW);
      StringBuilder seen = new StringBuilder();
      for (int i = 0; i < 8; i++) {
        Attempt attempt = fresh.attempt(name, "10.0.0.1");
        seen.append(attempt.refusedFor()).append(attempt.lockedFor()).append(';');
        clock.now = clock.now.plusSeconds(1);
      }
      clock.now = clock.now.minusSeconds(8);
      answers.add(seen.toString());
    }

    assertThat(answers).hasSize(3).containsOnly(answers.get(0));
    assertThat(answers.get(0)).contains("Optional[PT14M55S]");
  }

  @Test
  void parallel_attempts_from_many_addresses_never_pass_the_name_lock_together() throws Exception {
    int threads = 64;
    ExecutorService pool = Executors.newFixedThreadPool(16);
    CountDownLatch start = new CountDownLatch(1);
    List<Future<Attempt>> results = new ArrayList<>();
    for (int i = 0; i < threads; i++) {
      String address = "10.0.0." + i;
      results.add(
          pool.submit(() -> {
            start.await();
            return production.attempt("staff.dev", address);
          }));
    }
    start.countDown();
    int unlocked = 0;
    for (Future<Attempt> result : results) {
      Attempt attempt = result.get(10, TimeUnit.SECONDS);
      assertThat(attempt.refused()).isFalse();
      unlocked += attempt.nameLocked() ? 0 : 1;
    }
    pool.shutdown();

    assertThat(unlocked).isEqualTo(5);
  }
}
