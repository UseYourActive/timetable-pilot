package bg.tuvarna.timetable.settings.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class PublicHolidaysTest {

  private static List<LocalDate> dates(int year) {
    return PublicHolidays.of(year).stream().map(NonTeachingDay::first).toList();
  }

  @ParameterizedTest(name = "{0}")
  @CsvSource({
    "2021, 2021-05-02",
    "2022, 2022-04-24",
    "2023, 2023-04-16",
    "2024, 2024-05-05",
    "2025, 2025-04-20",
    "2026, 2026-04-12",
    "2027, 2027-05-02",
    "2028, 2028-04-16"
  })
  void orthodox_easter_matches_the_published_dates(int year, LocalDate easter) {
    assertThat(PublicHolidays.orthodoxEaster(year)).isEqualTo(easter);
    assertThat(dates(year))
        .contains(easter.minusDays(2), easter.minusDays(1), easter, easter.plusDays(1));
  }

  @Test
  void easter_frees_friday_to_monday_and_a_holiday_on_its_saturday_moves_after_it() {
    // 2027: Easter is 2 May, and 1 May (a Saturday) is also Holy Saturday, so Tuesday 4 May is
    // free.
    assertThat(dates(2027))
        .contains(
            LocalDate.of(2027, 4, 30),
            LocalDate.of(2027, 5, 1),
            LocalDate.of(2027, 5, 2),
            LocalDate.of(2027, 5, 3),
            LocalDate.of(2027, 5, 4))
        .doesNotContain(LocalDate.of(2027, 4, 29), LocalDate.of(2027, 5, 5));
    assertThat(PublicHolidays.of(2027))
        .contains(
            new NonTeachingDay(
                "Велика събота; Ден на труда", LocalDate.of(2027, 5, 1), LocalDate.of(2027, 5, 1)));
  }

  @Test
  void a_fixed_holiday_on_a_weekend_frees_the_next_working_day() {
    // 6 September 2026 is a Sunday: Monday 7 September is free, as on the official sheets.
    assertThat(dates(2026)).contains(LocalDate.of(2026, 9, 7));
    // 24-26 December 2026: Thursday, Friday, Saturday; Monday 28 December is free.
    assertThat(dates(2026))
        .contains(LocalDate.of(2026, 12, 28))
        .doesNotContain(LocalDate.of(2026, 12, 29));
    // 25 and 26 December 2027 are a Saturday and a Sunday: Monday and Tuesday are free.
    assertThat(dates(2027)).contains(LocalDate.of(2027, 12, 27), LocalDate.of(2027, 12, 28));
    // 22 September 2026 is a Tuesday: nothing moves.
    assertThat(dates(2026))
        .contains(LocalDate.of(2026, 9, 22))
        .doesNotContain(LocalDate.of(2026, 9, 23), LocalDate.of(2026, 9, 21));
  }

  @Test
  void the_day_of_education_is_not_moved() {
    // 1 November 2026 is a Sunday; Monday 2 November is a teaching day.
    assertThat(dates(2026))
        .contains(LocalDate.of(2026, 11, 1))
        .doesNotContain(LocalDate.of(2026, 11, 2));
  }

  @Test
  void every_suggestion_has_a_name_and_none_overlap() {
    for (int year = 2020; year <= 2040; year++) {
      List<NonTeachingDay> days = PublicHolidays.of(year);
      assertThat(new AcademicCalendar(days).days()).hasSameSizeAs(days);
      assertThat(days).allSatisfy(day -> assertThat(day.name()).isNotBlank());
    }
  }
}
