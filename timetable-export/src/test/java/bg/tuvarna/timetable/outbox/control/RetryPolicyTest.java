package bg.tuvarna.timetable.outbox.control;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.runtime.configuration.DurationConverter;
import io.smallrye.config.SmallRyeConfigBuilder;
import java.time.Duration;
import java.util.Map;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

/** The waits between the tries of a failed export (ticket #541). */
class RetryPolicyTest {

  private static RetryPolicy policy(Map<String, String> settings) {
    return new RetryPolicy(
        new SmallRyeConfigBuilder()
            .withConverter(Duration.class, 200, new DurationConverter())
            .withMapping(RetryConfig.class)
            .withDefaultValues(settings)
            .build()
            .getConfigMapping(RetryConfig.class));
  }

  @Test
  void by_default_the_wait_doubles_from_ten_seconds_and_the_tenth_try_is_the_last() {
    RetryPolicy policy = policy(Map.of());

    assertThat(policy.maxTries()).isEqualTo(10);
    assertThat(IntStream.rangeClosed(1, 9).mapToObj(n -> policy.waitAfter(n).orElseThrow()))
        .extracting(Duration::toSeconds)
        .containsExactly(10L, 20L, 40L, 80L, 160L, 320L, 640L, 1280L, 2560L);
    assertThat(policy.waitAfter(10)).isEmpty();
    assertThat(policy.waitAfter(11)).isEmpty();
  }

  @Test
  void the_settings_change_the_number_of_tries_and_the_waits() {
    RetryPolicy policy =
        policy(
            Map.of(
                "timetable.export.retry.max-tries", "5",
                "timetable.export.retry.first-wait", "2s",
                "timetable.export.retry.max-wait", "5s"));

    assertThat(IntStream.rangeClosed(1, 4).mapToObj(n -> policy.waitAfter(n).orElseThrow()))
        .extracting(Duration::toSeconds)
        .containsExactly(2L, 4L, 5L, 5L);
    assertThat(policy.waitAfter(5)).isEmpty();
  }

  @Test
  void a_first_wait_above_the_longest_one_is_cut_to_it() {
    RetryPolicy policy =
        policy(
            Map.of(
                "timetable.export.retry.first-wait", "2h",
                "timetable.export.retry.max-wait", "1h"));

    assertThat(policy.waitAfter(1)).contains(Duration.ofHours(1));
  }

  @Test
  void a_very_high_number_of_tries_keeps_the_longest_wait() {
    RetryPolicy policy = policy(Map.of("timetable.export.retry.max-tries", "100000"));

    assertThat(policy.waitAfter(99_999)).contains(Duration.ofHours(1));
  }
}
