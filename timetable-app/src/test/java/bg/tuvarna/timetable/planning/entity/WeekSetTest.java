package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.constraints.IntRange;
import org.junit.jupiter.api.Test;

class WeekSetTest {

  @Test
  void full_term_is_weeks_1_to_15() {
    WeekSet term = WeekSet.fullTerm();
    assertThat(term.weeks()).hasSize(15).startsWith(1).endsWith(15);
    assertThat(term.lastWeek()).isEqualTo(15);
    assertThat(term.label()).isEmpty();
    assertThat(term.parity()).isEqualTo(WeekParity.EVERY);
  }

  @Test
  void halves_of_the_term_do_not_overlap() {
    assertThat(WeekSet.range(1, 7).overlaps(WeekSet.range(8, 15))).isFalse();
    assertThat(WeekSet.range(1, 8).overlaps(WeekSet.range(8, 15))).isTrue();
  }

  @Test
  void odd_and_even_weeks() {
    WeekSet odd = WeekSet.fullTerm().oddWeeks();
    WeekSet even = WeekSet.fullTerm().evenWeeks();
    assertThat(odd.weeks()).containsExactly(1, 3, 5, 7, 9, 11, 13, 15);
    assertThat(even.weeks()).containsExactly(2, 4, 6, 8, 10, 12, 14);
    assertThat(odd.parity()).isEqualTo(WeekParity.ODD);
    assertThat(even.parity()).isEqualTo(WeekParity.EVEN);
    assertThat(odd.label()).isEqualTo("неч. седм.");
    assertThat(even.label()).isEqualTo("четна седм.");
    assertThat(odd.overlaps(even)).isFalse();
  }

  @Test
  void partial_term_is_labelled_with_its_ranges() {
    assertThat(WeekSet.range(1, 7).label()).isEqualTo("седм. 1-7");
    assertThat(WeekSet.range(1, 3).union(WeekSet.range(9, 9)).ranges()).isEqualTo("1-3, 9");
    assertThat(WeekSet.range(4, 4).parity()).isEqualTo(WeekParity.EVERY);
    assertThat(WeekSet.range(2, 4)).hasToString("2-4");
  }

  @Test
  void set_operations() {
    WeekSet a = WeekSet.range(1, 10);
    assertThat(a.intersect(WeekSet.range(8, 15))).isEqualTo(WeekSet.range(8, 10));
    assertThat(a.contains(10)).isTrue();
    assertThat(a.contains(11)).isFalse();
    assertThat(a.contains(0)).isFalse();
    assertThat(a.contains(31)).isFalse();
    assertThat(new WeekSet(0).isEmpty()).isTrue();
    assertThat(new WeekSet(0).lastWeek()).isZero();
  }

  @Test
  void invalid_ranges_and_masks_are_rejected() {
    assertThatThrownBy(() -> WeekSet.range(0, 3)).isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> WeekSet.range(5, 3)).isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> WeekSet.range(1, 31)).isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new WeekSet(1)).isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new WeekSet(-2)).isInstanceOf(IllegalArgumentException.class);
  }

  @Property
  void a_range_holds_exactly_its_weeks(
      @ForAll @IntRange(min = 1, max = 30) int from, @ForAll @IntRange(min = 0, max = 29) int len) {
    int to = Math.min(30, from + len);
    WeekSet set = WeekSet.range(from, to);
    assertThat(set.weeks()).hasSize(to - from + 1);
    assertThat(set.lastWeek()).isEqualTo(to);
    assertThat(set.oddWeeks().union(set.evenWeeks())).isEqualTo(set);
    assertThat(set.overlaps(set)).isTrue();
  }
}
