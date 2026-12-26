package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.DayOfWeek;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class CalendarDayTest {

  private static final LocalDate TUESDAY = LocalDate.of(2026, 10, 6);

  @Test
  void a_weekly_slot_gives_the_weekday_without_a_date() {
    CalendarDay day = CalendarDay.of(new Timeslot(DayOfWeek.TUESDAY, 3));
    assertThat(day).isEqualTo(new CalendarDay(DayOfWeek.TUESDAY, null));
    assertThat(day).hasToString(TimeGrid.dayLabel(DayOfWeek.TUESDAY));
  }

  @Test
  void a_dated_slot_gives_its_date_as_on_the_part_time_sheets() {
    CalendarDay day = CalendarDay.of(Timeslot.on(TUESDAY, 5));
    assertThat(day).isEqualTo(new CalendarDay(DayOfWeek.TUESDAY, TUESDAY));
    assertThat(day).hasToString("06.10.2026 г.");
  }

  @Test
  void two_tuesdays_of_the_part_time_period_and_a_weekly_tuesday_are_three_days() {
    CalendarDay weekly = CalendarDay.of(new Timeslot(DayOfWeek.TUESDAY, 1));
    CalendarDay first = CalendarDay.of(Timeslot.on(TUESDAY, 1));
    CalendarDay second = CalendarDay.of(Timeslot.on(TUESDAY.plusWeeks(1), 1));
    assertThat(first).isNotEqualTo(second).isNotEqualTo(weekly);
    assertThat(second).isNotEqualTo(weekly);
    assertThat(CalendarDay.of(Timeslot.on(TUESDAY, 7))).isEqualTo(first);
  }
}
