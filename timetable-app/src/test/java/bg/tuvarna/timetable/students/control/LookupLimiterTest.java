package bg.tuvarna.timetable.students.control;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

/** The limit on faculty number lookups (ticket #42). */
class LookupLimiterTest {

  private static final class Ticking extends Clock {
    Instant now = Instant.parse("2026-12-26T10:00:00Z");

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

  @Test
  void more_lookups_than_the_limit_wait_until_the_window_ends() {
    Ticking clock = new Ticking();
    LookupLimiter limiter = new LookupLimiter(3, Duration.ofMinutes(1), clock);

    assertThat(limiter.acquire("10.0.0.1")).isZero();
    assertThat(limiter.acquire("10.0.0.1")).isZero();
    assertThat(limiter.acquire("10.0.0.1")).isZero();
    clock.now = clock.now.plusSeconds(20);
    assertThat(limiter.acquire("10.0.0.1")).isEqualTo(41);
    assertThat(limiter.acquire("10.0.0.2")).isZero();

    clock.now = clock.now.plusSeconds(40);
    assertThat(limiter.acquire("10.0.0.1")).isZero();
  }

  @Test
  void reset_forgets_every_client() {
    LookupLimiter limiter = new LookupLimiter(1, Duration.ofMinutes(1), new Ticking());
    limiter.acquire("a");
    assertThat(limiter.acquire("a")).isPositive();
    limiter.reset();
    assertThat(limiter.acquire("a")).isZero();
  }

  @Test
  void ended_windows_are_dropped_only_above_ten_thousand_addresses() {
    Ticking clock = new Ticking();
    LookupLimiter limiter = new LookupLimiter(3, Duration.ofMinutes(1), clock);
    for (int i = 0; i < 10_000; i++) {
      limiter.acquire("c" + i);
    }
    clock.now = clock.now.plusSeconds(61);
    limiter.acquire("late");
    assertThat(limiter.tracked()).isEqualTo(10_001);

    limiter.acquire("later");
    assertThat(limiter.tracked()).isEqualTo(2);
  }

  @Test
  void windows_still_running_are_kept_when_dropping() {
    Ticking clock = new Ticking();
    LookupLimiter limiter = new LookupLimiter(3, Duration.ofMinutes(1), clock);
    for (int i = 0; i < 10_001; i++) {
      limiter.acquire("c" + i);
    }
    clock.now = clock.now.plusSeconds(30);
    limiter.acquire("new");
    assertThat(limiter.tracked()).isEqualTo(10_002);
  }
}
