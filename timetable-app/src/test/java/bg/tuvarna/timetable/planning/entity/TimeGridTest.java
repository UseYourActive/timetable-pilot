package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The time grid of docs/spec.md ("Time grid"). */
class TimeGridTest {

  @Test
  void the_day_has_13_academic_hours_from_7_15_to_20_00() {
    assertThat(TimeGrid.hours()).hasSize(13);
    assertThat(TimeGrid.hour(1).start()).isEqualTo(LocalTime.of(7, 15));
    assertThat(TimeGrid.hour(13).end()).isEqualTo(LocalTime.of(20, 0));
  }

  @Test
  void periods_match_the_official_grid() {
    assertThat(TimeGrid.hour(2).end()).isEqualTo(LocalTime.of(9, 0)); // period 1 7:15-9:00
    assertThat(TimeGrid.hour(3).start()).isEqualTo(LocalTime.of(9, 15)); // period 2
    assertThat(TimeGrid.hour(5).start()).isEqualTo(LocalTime.of(11, 15)); // period 3 11:15-12:45
    assertThat(TimeGrid.hour(6).end()).isEqualTo(LocalTime.of(12, 45));
    assertThat(TimeGrid.hour(7).start()).isEqualTo(LocalTime.of(13, 30)); // period 4 after lunch
    assertThat(TimeGrid.hour(8).end()).isEqualTo(LocalTime.of(15, 0));
    assertThat(TimeGrid.hour(9).start()).isEqualTo(LocalTime.of(15, 15)); // period 5
    assertThat(TimeGrid.hour(11).start()).isEqualTo(LocalTime.of(17, 15)); // period 6
    assertThat(TimeGrid.hour(13).period()).isEqualTo(7); // one academic hour
  }

  @Test
  void every_hour_is_45_minutes_and_period_3_has_no_inner_break() {
    for (AcademicHour hour : TimeGrid.hours()) {
      assertThat(java.time.Duration.between(hour.start(), hour.end()).toMinutes()).isEqualTo(45);
    }
    assertThat(TimeGrid.hour(5).end()).isEqualTo(TimeGrid.hour(6).start());
  }

  @Test
  void r1_classes_are_planned_monday_to_friday_at_period_starts() {
    assertThat(TimeGrid.DAYS)
        .containsExactly(
            DayOfWeek.MONDAY,
            DayOfWeek.TUESDAY,
            DayOfWeek.WEDNESDAY,
            DayOfWeek.THURSDAY,
            DayOfWeek.FRIDAY);
    assertThat(TimeGrid.timeslots()).hasSize(40).contains(new Timeslot(DayOfWeek.FRIDAY, 11));
    assertThat(TimeGrid.timeslots(2)).hasSize(30).doesNotContain(new Timeslot(DayOfWeek.MONDAY, 2));
    assertThat(TimeGrid.startHours(2)).containsExactly(1, 3, 5, 7, 9, 11);
    // 3-hour classes also at 8:15 and 14:15, never into lunch
    assertThat(TimeGrid.startHours(3)).containsExactly(1, 2, 3, 7, 8, 9, 11);
  }

  @Test
  void r5_lunch_and_day_end_checks() {
    assertThat(TimeGrid.crossesLunch(5, 2)).isFalse();
    assertThat(TimeGrid.crossesLunch(5, 3)).isTrue();
    assertThat(TimeGrid.crossesLunch(6, 2)).isTrue();
    assertThat(TimeGrid.crossesLunch(7, 3)).isFalse();
    assertThat(TimeGrid.crossesLunch(1, 3)).isFalse();
    assertThat(TimeGrid.endsAfterDay(11, 3)).isFalse();
    assertThat(TimeGrid.endsAfterDay(12, 3)).isTrue();
  }

  @Test
  void unknown_hour_is_rejected() {
    assertThatThrownBy(() -> TimeGrid.hour(0)).isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> TimeGrid.hour(14)).isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void day_labels_are_bulgarian() {
    assertThat(TimeGrid.dayLabel(DayOfWeek.MONDAY)).isEqualTo("понеделник");
    assertThat(TimeGrid.dayLabel(DayOfWeek.SUNDAY)).isEqualTo("неделя");
    assertThat(new Timeslot(DayOfWeek.TUESDAY, 7)).hasToString("вторник 13:30");
  }

  @Test
  void hour_overlap_is_half_open() {
    AcademicHour first = TimeGrid.hour(1);
    assertThat(first.overlaps(LocalTime.of(8, 0), LocalTime.of(9, 0))).isFalse();
    assertThat(first.overlaps(LocalTime.of(7, 0), LocalTime.of(7, 16))).isTrue();
    assertThat(first.overlaps(LocalTime.of(6, 0), LocalTime.of(7, 15))).isFalse();
  }

  @Test
  void part_time_sheets_label_the_noon_hour_and_the_break_as_the_official_sheets() {
    List<AcademicHour> partTime = TimeGrid.partTimeHours();
    assertThat(partTime).hasSize(TimeGrid.HOURS_PER_DAY);
    assertThat(partTime.get(5).start()).isEqualTo(LocalTime.of(12, 15));
    assertThat(partTime.get(5).end()).isEqualTo(LocalTime.of(13, 0));
    assertThat(partTime.get(TimeGrid.PART_TIME_BREAK_HOUR - 1).start())
        .isEqualTo(LocalTime.of(13, 15));
    assertThat(partTime.get(TimeGrid.PART_TIME_BREAK_HOUR - 1).end())
        .isEqualTo(LocalTime.of(14, 0));
    for (int i : List.of(0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 12)) {
      assertThat(partTime.get(i)).isEqualTo(TimeGrid.hours().get(i));
    }
  }
}
