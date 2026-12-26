package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TermCalendarTest {

  /** A Wednesday, so week 1 starts on the Monday before it. */
  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 16);

  @ParameterizedTest(name = "{0} is in week {1}")
  @CsvSource({
    "2026-09-15, 0", // the day before the start, even inside the same Monday-to-Sunday week
    "2026-09-14, 0", // the Monday of the first week, still before the start
    "2026-09-16, 1", // the start itself
    "2026-09-20, 1", // the Sunday that ends week 1
    "2026-09-21, 2", // the next Monday opens week 2
    "2026-09-27, 2",
    "2026-09-28, 3",
    "2026-12-28, 16",
    "2027-01-03, 16"
  })
  void counts_monday_to_sunday_weeks_from_the_term_start(LocalDate date, int week) {
    assertThat(TermCalendar.week(TERM_START, date)).isEqualTo(week);
  }

  @ParameterizedTest(name = "a term starting on {0}: {1} is in week {2}")
  @CsvSource({
    "2026-09-14, 2026-09-14, 1", // a Monday start
    "2026-09-14, 2026-09-21, 2",
    "2026-09-20, 2026-09-20, 1", // a Sunday start: the week is a single day
    "2026-09-20, 2026-09-21, 2"
  })
  void week_one_is_the_calendar_week_that_holds_the_start(
      LocalDate termStart, LocalDate date, int week) {
    assertThat(TermCalendar.week(termStart, date)).isEqualTo(week);
  }
}
