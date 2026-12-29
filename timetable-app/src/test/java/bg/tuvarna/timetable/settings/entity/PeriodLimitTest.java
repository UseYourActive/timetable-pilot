package bg.tuvarna.timetable.settings.entity;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class PeriodLimitTest {

  private static final LocalDate FIRST = LocalDate.of(2026, 8, 31);

  @Test
  void a_period_of_366_days_is_accepted() {
    assertThatCode(() -> PeriodLimit.check("Сесия", FIRST, FIRST.plusDays(365)))
        .doesNotThrowAnyException();
  }

  @Test
  void a_period_of_367_days_is_refused_with_its_name_length_and_the_limit() {
    assertThatThrownBy(() -> PeriodLimit.check("Сесия", FIRST, FIRST.plusDays(366)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage(
            "Твърде дълъг период „Сесия“: 2026-08-31 – 2027-09-01 са 367 дни, "
                + "а са позволени най-много 366 дни.");
  }
}
