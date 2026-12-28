package bg.tuvarna.timetable.requests.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.atomic.AtomicReference;
import org.jboss.logging.MDC;
import org.junit.jupiter.api.Test;

class RequestNumberTest {

  @Test
  void accepts_8_to_64_letters_digits_dots_dashes_and_underscores_only() {
    assertThat(RequestNumber.accepted("abcd-123")).contains("abcd-123");
    assertThat(RequestNumber.accepted("a".repeat(64))).isPresent();
    assertThat(RequestNumber.accepted("a".repeat(65))).isEmpty();
    assertThat(RequestNumber.accepted("abc-123")).isEmpty();
    assertThat(RequestNumber.accepted("abcd 1234")).isEmpty();
    assertThat(RequestNumber.accepted("abcd-1234\nERROR")).isEmpty();
    assertThat(RequestNumber.accepted(null)).isEmpty();
  }

  @Test
  void a_safe_number_is_kept_and_any_other_is_replaced_by_a_new_one() {
    assertThat(RequestNumber.of("export.run_0001")).isEqualTo("export.run_0001");
    assertThat(RequestNumber.of("bad;number")).hasSize(36).isNotEqualTo("bad;number");
    assertThat(RequestNumber.of(null)).hasSize(36);
    assertThat(RequestNumber.create()).isNotEqualTo(RequestNumber.create());
  }

  @Test
  void a_step_runs_under_the_number_and_the_context_is_restored_afterwards() {
    MDC.put(RequestNumber.MDC_KEY, "outer-number");
    try {
      String seen = RequestNumber.within("inner-number", RequestNumber::current);
      assertThat(seen).isEqualTo("inner-number");
      assertThat(RequestNumber.current()).isEqualTo("outer-number");

      AtomicReference<String> without = new AtomicReference<>("not run");
      RequestNumber.within(null, () -> without.set(RequestNumber.current()));
      assertThat(without.get()).isNull();
      assertThat(RequestNumber.current()).isEqualTo("outer-number");
    } finally {
      MDC.remove(RequestNumber.MDC_KEY);
    }
    RequestNumber.within("only-inside", () -> assertThat(RequestNumber.current()).isNotNull());
    assertThat(RequestNumber.current()).isNull();
  }
}
