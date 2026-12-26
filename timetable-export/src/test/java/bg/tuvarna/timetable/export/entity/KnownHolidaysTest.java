package bg.tuvarna.timetable.export.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class KnownHolidaysTest {

  @Test
  void orthodox_easter_matches_the_published_dates() {
    assertThat(KnownHolidays.orthodoxEaster(2026)).isEqualTo(LocalDate.of(2026, 4, 12));
    assertThat(KnownHolidays.orthodoxEaster(2027)).isEqualTo(LocalDate.of(2027, 5, 2));
    assertThat(KnownHolidays.orthodoxEaster(2025)).isEqualTo(LocalDate.of(2025, 4, 20));
  }

  @Test
  void easter_frees_friday_to_monday() {
    assertThat(KnownHolidays.of(2027))
        .contains(
            LocalDate.of(2027, 4, 30),
            LocalDate.of(2027, 5, 1),
            LocalDate.of(2027, 5, 2),
            LocalDate.of(2027, 5, 3))
        .doesNotContain(LocalDate.of(2027, 4, 29), LocalDate.of(2027, 5, 4));
  }

  @Test
  void a_fixed_holiday_on_a_weekend_frees_the_next_working_day() {
    // 6 September 2026 is a Sunday: Monday 7 September is free, as on the official sheets.
    assertThat(KnownHolidays.of(2026)).contains(LocalDate.of(2026, 9, 7));
    // 24-26 December 2026: Thursday, Friday, Saturday; Monday 28 December is free.
    assertThat(KnownHolidays.of(2026))
        .contains(LocalDate.of(2026, 12, 28))
        .doesNotContain(LocalDate.of(2026, 12, 29));
    // 22 September 2026 is a Tuesday: nothing moves.
    assertThat(KnownHolidays.of(2026))
        .contains(LocalDate.of(2026, 9, 22))
        .doesNotContain(LocalDate.of(2026, 9, 23), LocalDate.of(2026, 9, 21));
  }

  @Test
  void the_day_of_education_is_not_moved() {
    // 1 November 2026 is a Sunday; Monday 2 November is a teaching day.
    assertThat(KnownHolidays.of(2026))
        .contains(LocalDate.of(2026, 11, 1))
        .doesNotContain(LocalDate.of(2026, 11, 2));
  }

  @Test
  void around_covers_the_year_of_the_term_start_and_the_next() {
    Set<LocalDate> days = KnownHolidays.around(LocalDate.of(2026, 9, 14));
    assertThat(days).contains(LocalDate.of(2026, 12, 25), LocalDate.of(2027, 3, 3));
  }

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
