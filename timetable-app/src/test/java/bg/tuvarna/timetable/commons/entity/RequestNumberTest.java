package bg.tuvarna.timetable.commons.entity;

import static org.assertj.core.api.Assertions.assertThat;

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
  void a_step_runs_under_the_number_and_the_context_is_restored_afterwards() {
    MDC.put(RequestNumber.MDC_KEY, "outer-number");
    try {
      String seen = RequestNumber.within("inner-number", RequestNumber::current);
      assertThat(seen).isEqualTo("inner-number");
      assertThat(RequestNumber.current()).isEqualTo("outer-number");
    } finally {
      MDC.remove(RequestNumber.MDC_KEY);
    }
    RequestNumber.within(null, () -> assertThat(RequestNumber.current()).isNull());
    assertThat(RequestNumber.current()).isNull();
  }
}
