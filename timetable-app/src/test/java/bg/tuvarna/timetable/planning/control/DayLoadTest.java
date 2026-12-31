package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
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
  void a_gap_of_even_weeks_only_counts() {
    var first = lesson().at(MONDAY, 1).build();
    var odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 3).build();
    var last = lesson().at(MONDAY, 5).build();
    assertThat(DayLoad.gapHours(List.of(first, odd, last))).isEqualTo(2);
  }

  @Test
  void a_gap_filled_in_odd_and_in_even_weeks_is_none() {
    var first = lesson().at(MONDAY, 1).build();
    var odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 3).build();
    var even = lesson().weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 3).build();
    var last = lesson().at(MONDAY, 5).build();
    assertThat(DayLoad.gapHours(List.of(first, odd, even, last))).isZero();
  }

  @Test
  void classes_that_share_no_week_make_no_gap() {
    var odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 1).build();
    var even = lesson().weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 5).build();
    assertThat(DayLoad.gapHours(List.of(odd, even))).isZero();
    var firstHalf = lesson().weeks(WeekSet.range(1, 7)).at(MONDAY, 1).build();
    var secondHalf = lesson().weeks(WeekSet.range(8, 15)).at(MONDAY, 5).build();
    assertThat(DayLoad.gapHours(List.of(firstHalf, secondHalf))).isZero();
  }

  @Test
  void the_week_with_the_most_idle_hours_counts_wherever_it_is() {
    var every = lesson().at(MONDAY, 1).build();
    var firstHalf = lesson().weeks(WeekSet.range(1, 7)).at(MONDAY, 5).build(); // 2 idle
    var secondHalf = lesson().weeks(WeekSet.range(8, 14)).at(MONDAY, 9).build(); // 6 idle
    var lastWeek = lesson().weeks(WeekSet.range(15, 15)).at(MONDAY, 7).build(); // 4 idle
    assertThat(DayLoad.gapHours(List.of(every, firstHalf, secondHalf, lastWeek))).isEqualTo(6);
    assertThat(DayLoad.gapHours(List.of(lastWeek, secondHalf, firstHalf, every))).isEqualTo(6);
  }

  @Test
  void part_time_classes_of_one_date_meet_whatever_their_weeks() {
    var date = LocalDate.of(2026, 9, 21);
    var early = lesson().weeks(WeekSet.range(1, 1)).on(date, 2).build();
    var late = lesson().weeks(WeekSet.range(2, 2)).on(date, 8).build();
    assertThat(DayLoad.gapHours(List.of(early, late))).isEqualTo(4);
  }

  @Test
  void a_subgroup_has_no_gap_after_the_end_of_its_own_term() {
    var shorter = Map.of(A, 10);
    var first = lesson().groups(A, B).shorterTerms(shorter).at(MONDAY, 1).build();
    var middle = lesson().groups(A).weeks(WeekSet.range(1, 10)).at(MONDAY, 3).build();
    var last = lesson().groups(A, B).shorterTerms(shorter).at(MONDAY, 5).build();
    assertThat(DayLoad.gapHours(List.of(first, middle, last), A)).isZero();
    assertThat(DayLoad.gapHours(List.of(first, last), B)).isEqualTo(2);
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
  void a_day_without_classes_has_no_occupied_hours() {
    assertThat(DayLoad.occupiedHours(List.of())).isZero();
  }

  @Test
  void occupied_hours_of_eight_nine_and_ten_hours() {
    var first = lesson().at(MONDAY, 1).build();
    var second = lesson().at(MONDAY, 3).build();
    var third = lesson().at(MONDAY, 5).build();
    var fourth = lesson().at(MONDAY, 7).build();
    var ninth = lesson().hours(1).at(MONDAY, 9).build();
    var tenth = lesson().at(MONDAY, 9).build();
    assertThat(DayLoad.occupiedHours(List.of(first, second, third, fourth))).isEqualTo(8);
    assertThat(DayLoad.occupiedHours(List.of(first, second, third, fourth, ninth))).isEqualTo(9);
    assertThat(DayLoad.occupiedHours(List.of(tenth, fourth, third, second, first))).isEqualTo(10);
  }

  @Test
  void hours_occupied_twice_count_once() {
    var longOne = lesson().hours(3).at(MONDAY, 1).build(); // hours 1-3
    var parallel = lesson().at(MONDAY, 1).build(); // hours 1-2
    var partly = lesson().at(MONDAY, 3).build(); // hours 3-4
    assertThat(DayLoad.occupiedHours(List.of(longOne, parallel, partly))).isEqualTo(4);
    assertThat(DayLoad.peakWeeklyHours(List.of(longOne, parallel, partly))).isEqualTo(7);
  }

  @Test
  void occupied_hours_take_the_busiest_week() {
    var every = lesson().at(MONDAY, 1).build();
    var odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).hours(3).at(MONDAY, 8).build();
    var even = lesson().weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 3).build();
    var lastWeek = lesson().weeks(WeekSet.range(15, 15)).at(MONDAY, 11).build();
    assertThat(DayLoad.occupiedHours(List.of(every, odd, even))).isEqualTo(5);
    assertThat(DayLoad.occupiedHours(List.of(even, every, lastWeek, odd))).isEqualTo(7);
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

  @Test
  void a_day_has_a_single_class_week_when_one_week_has_exactly_one() {
    var first = lesson().at(MONDAY, 1).build();
    var second = lesson().at(MONDAY, 3).build();
    assertThat(DayLoad.hasSingleClassWeek(List.of(), A)).isFalse();
    assertThat(DayLoad.hasSingleClassWeek(List.of(first), A)).isTrue();
    assertThat(DayLoad.hasSingleClassWeek(List.of(first, second), A)).isFalse();
  }

  @Test
  void odd_and_even_weeks_are_looked_at_separately_for_a_single_class() {
    var odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 1).build();
    var even = lesson().weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 1).build();
    var every = lesson().at(MONDAY, 3).build();
    var other = lesson().at(MONDAY, 5).build();
    assertThat(DayLoad.hasSingleClassWeek(List.of(odd, even), A)).isTrue();
    assertThat(DayLoad.hasSingleClassWeek(List.of(odd, every), A)).isTrue(); // even weeks
    assertThat(DayLoad.hasSingleClassWeek(List.of(odd, even, every), A)).isFalse();
    assertThat(DayLoad.hasSingleClassWeek(List.of(every, other, odd), A)).isFalse();
    assertThat(DayLoad.hasSingleClassWeek(List.of(odd, every, other), A)).isFalse();
  }

  @Test
  void a_joined_class_after_the_own_term_is_no_class_of_the_day() {
    var joined = lesson().groups(A, B).shorterTerms(Map.of(A, 10)).at(MONDAY, 1).build();
    var untilTen = lesson().groups(A, B).weeks(WeekSet.range(1, 10)).at(MONDAY, 3).build();
    var afterTen =
        lesson()
            .groups(A, B)
            .weeks(WeekSet.range(11, 15))
            .shorterTerms(Map.of(A, 10))
            .at(MONDAY, 5)
            .build();
    assertThat(DayLoad.hasSingleClassWeek(List.of(joined, untilTen), A)).isFalse();
    assertThat(DayLoad.hasSingleClassWeek(List.of(joined, untilTen), B)).isTrue();
    assertThat(DayLoad.hasSingleClassWeek(List.of(afterTen), A)).isFalse();
    assertThat(DayLoad.hasSingleClassWeek(List.of(afterTen), B)).isTrue();
  }
}
