package bg.tuvarna.timetable.settings.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class AcademicCalendarTest {

  private static final LocalDate DEC_24 = LocalDate.of(2026, 12, 24);
  private static final LocalDate DEC_26 = LocalDate.of(2026, 12, 26);

  @Test
  void a_range_covers_every_day_from_first_to_last() {
    assertThat(new NonTeachingDay("Коледа", DEC_24, DEC_26).dates())
        .containsExactly(DEC_24, DEC_24.plusDays(1), DEC_26);
    assertThat(NonTeachingDay.of("Бъдни вечер", DEC_24, null).dates()).containsExactly(DEC_24);
  }

  @Test
  void a_reversed_range_is_refused() {
    assertThatThrownBy(() -> new NonTeachingDay("Коледа", DEC_26, DEC_24))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("завършва преди да започне");
  }

  @Test
  void a_day_without_a_name_is_refused() {
    assertThatThrownBy(() -> NonTeachingDay.of("  ", DEC_24, null))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void overlapping_ranges_are_refused() {
    NonTeachingDay christmas = new NonTeachingDay("Коледа", DEC_24, DEC_26);
    NonTeachingDay inside = NonTeachingDay.of("Ректорски ден", DEC_26, null);
    assertThatThrownBy(() -> new AcademicCalendar(List.of(inside, christmas)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("се застъпват");
    assertThatThrownBy(() -> new AcademicCalendar(List.of(christmas, christmas)))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void touching_ranges_are_allowed_and_sorted() {
    NonTeachingDay christmas = new NonTeachingDay("Коледа", DEC_24, DEC_26);
    NonTeachingDay after = NonTeachingDay.of("Ваканция", DEC_26.plusDays(1), DEC_26.plusDays(3));
    AcademicCalendar calendar = new AcademicCalendar(List.of(after, christmas));
    assertThat(calendar.days()).containsExactly(christmas, after);
    assertThat(calendar.dates()).hasSize(6).first().isEqualTo(DEC_24);
    assertThat(calendar.datesBetween(DEC_26, DEC_26.plusDays(1)))
        .containsExactly(DEC_26, DEC_26.plusDays(1));
  }

  @Test
  void a_stored_range_over_the_limit_can_still_be_read() {
    NonTeachingDay tooLong = new NonTeachingDay("Стара", DEC_24, DEC_24.plusDays(366));
    assertThat(new AcademicCalendar(List.of(tooLong)).dates()).hasSize(367);
  }
}
