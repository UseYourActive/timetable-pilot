package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.List;
import org.junit.jupiter.api.Test;

class DayLoadTest {

  @Test
  void no_lessons_no_gaps_no_hours() {
    assertThat(DayLoad.gapHours(List.of())).isZero();
    assertThat(DayLoad.peakWeeklyHours(List.of())).isZero();
    assertThat(DayLoad.excessHours(List.of())).isZero();
    assertThat(DayLoad.hasLecturesOnlyWeek(List.of())).isFalse();
  }

  @Test
  void gaps_are_counted_in_idle_hours_in_any_order() {
    var late = lesson().at(MONDAY, 9).build();
    var early = lesson().at(MONDAY, 1).build();
    assertThat(DayLoad.gapHours(List.of(late, early))).isEqualTo(6);
  }

  @Test
  void overlapping_lessons_extend_the_busy_time() {
    var longOne = lesson().hours(3).at(MONDAY, 1).build(); // hours 1-3
    var parallel = lesson().at(MONDAY, 1).build(); // hours 1-2
    var next = lesson().at(MONDAY, 5).build(); // gap: hour 4
    assertThat(DayLoad.gapHours(List.of(parallel, longOne, next))).isEqualTo(1);
  }

  @Test
  void peak_hours_take_the_busiest_week() {
    var every = lesson().hours(3).at(MONDAY, 1).build();
    var firstHalf = lesson().weeks(WeekSet.range(1, 7)).at(MONDAY, 5).build();
    var secondHalf = lesson().hours(3).weeks(WeekSet.range(8, 15)).at(MONDAY, 7).build();
    assertThat(DayLoad.peakWeeklyHours(List.of(every, firstHalf, secondHalf))).isEqualTo(6);
    assertThat(DayLoad.excessHours(List.of(every, firstHalf, secondHalf))).isZero();
    var extra = lesson().hours(2).at(MONDAY, 11).build();
    assertThat(DayLoad.excessHours(List.of(every, firstHalf, secondHalf, extra))).isEqualTo(2);
  }

  @Test
  void lectures_only_week() {
    var lecture = lesson().build();
    var lab = lesson().type(LessonType.LAB).build();
    var sport = lesson().type(LessonType.SPORT).build();
    assertThat(DayLoad.hasLecturesOnlyWeek(List.of(lecture))).isTrue();
    assertThat(DayLoad.hasLecturesOnlyWeek(List.of(lecture, lab))).isFalse();
    assertThat(DayLoad.hasLecturesOnlyWeek(List.of(lecture, sport))).isFalse();
    assertThat(DayLoad.hasLecturesOnlyWeek(List.of(lab))).isFalse();
  }
}
