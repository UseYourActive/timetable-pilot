package bg.tuvarna.timetable.export.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Teaching weeks turned into dates, without the holidays (ticket #40). */
class TeachingCalendarTest {

  @Test
  void teaching_weeks_start_on_the_monday_of_the_first_teaching_day() {
    TeachingCalendar calendar = new TeachingCalendar(LocalDate.of(2026, 9, 16), Set.of());
    assertThat(calendar.dateOf(1, DayOfWeek.MONDAY)).isEqualTo(LocalDate.of(2026, 9, 14));
    assertThat(calendar.dateOf(2, DayOfWeek.FRIDAY)).isEqualTo(LocalDate.of(2026, 9, 25));
    // The Monday of week 1 is before the first teaching day (a Wednesday): no class.
    assertThat(calendar.dates(DayOfWeek.MONDAY, List.of(1, 2)))
        .containsExactly(LocalDate.of(2026, 9, 21));
    assertThat(calendar.dates(DayOfWeek.WEDNESDAY, List.of(1)))
        .containsExactly(LocalDate.of(2026, 9, 16));
    assertThatThrownBy(() -> calendar.dateOf(0, DayOfWeek.MONDAY))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void holidays_are_not_teaching_days() {
    TeachingCalendar calendar =
        new TeachingCalendar(LocalDate.of(2026, 9, 14), Set.of(LocalDate.of(2026, 9, 22)));
    assertThat(calendar.dates(DayOfWeek.TUESDAY, List.of(1, 2, 3)))
        .containsExactly(LocalDate.of(2026, 9, 15), LocalDate.of(2026, 9, 29));
  }
}
