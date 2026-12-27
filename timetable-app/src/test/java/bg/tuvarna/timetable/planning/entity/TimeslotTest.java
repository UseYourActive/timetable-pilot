package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.DayOfWeek;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

class TimeslotTest {

  private static final LocalDate TUESDAY = LocalDate.of(2026, 10, 6);

  @Test
  void a_dated_slot_shows_its_date_as_on_the_part_time_sheets() {
    assertThat(Timeslot.on(TUESDAY, 1).toString()).startsWith("06.10.2026 г. ");
  }

  @Test
  void a_weekly_slot_shows_its_weekday() {
    assertThat(new Timeslot(DayOfWeek.TUESDAY, 1).toString())
        .startsWith(TimeGrid.dayLabel(DayOfWeek.TUESDAY) + " ");
  }
}
