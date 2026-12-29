package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.TUESDAY;
import static java.time.DayOfWeek.WEDNESDAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** When the record that a class is not held on a date applies to a timetable (F2). */
class LessonCancellationsTest {

  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 14); // Monday, week 1
  private static final LocalDate TUESDAY_1 = LocalDate.of(2026, 9, 15);
  private static final LocalDate TUESDAY_2 = LocalDate.of(2026, 9, 22);
  private static final AcademicCalendar NO_FREE_DAYS = new AcademicCalendar(List.of());

  private final Lesson tuesday = lesson().at(TUESDAY, 3).in(HALL).build();

  private static Optional<String> why(@Nullable Lesson lesson, LocalDate date) {
    return LessonCancellations.whyNotHeld(lesson, date, TERM_START, NO_FREE_DAYS);
  }

  private static LessonCancellation markedAt(int startHour) {
    return new LessonCancellation(
        UUID.randomUUID(),
        UUID.randomUUID(),
        "L1",
        TUESDAY_1,
        startHour,
        OffsetDateTime.parse("2026-09-14T08:00:00Z"),
        "maria");
  }

  @Test
  void a_weekly_class_on_its_weekday_in_a_teaching_week_is_held() {
    assertThat(why(tuesday, TUESDAY_1)).isEmpty();
    assertThat(LessonCancellations.requireHeld(tuesday, TUESDAY_1, TERM_START, NO_FREE_DAYS))
        .isSameAs(tuesday);
  }

  @Test
  void an_unknown_class_is_not_held() {
    assertThat(why(null, TUESDAY_1)).contains("Няма такова занятие в разписа");
    assertThatThrownBy(
            () -> LessonCancellations.requireHeld(null, TUESDAY_1, TERM_START, NO_FREE_DAYS))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Няма такова занятие в разписа");
  }

  @Test
  void a_class_without_a_time_or_a_room_is_not_held() {
    assertThat(why(new Lesson(lesson().spec(), List.of(HALL)), TUESDAY_1))
        .contains("Занятието няма ден, час и зала в този разпис");
    tuesday.setRoom(null);
    assertThat(why(tuesday, TUESDAY_1)).hasValueSatisfying(r -> assertThat(r).contains("няма ден"));
  }

  @Test
  void a_part_time_class_is_refused_even_on_its_own_date() {
    Lesson partTime = lesson().on(TUESDAY_1, 2).in(HALL).build();
    assertThat(why(partTime, TUESDAY_1))
        .hasValueSatisfying(reason -> assertThat(reason).contains("задочно"));
  }

  @Test
  void another_weekday_names_both_days() {
    assertThat(why(tuesday, LocalDate.of(2026, 9, 16)))
        .contains("Денят на занятието е вторник, а 16.09.2026 г. е сряда");
  }

  @Test
  void a_date_before_the_term_start_is_refused() {
    assertThat(why(tuesday, LocalDate.of(2026, 9, 8)))
        .contains("08.09.2026 г. е преди началото на семестъра (14.09.2026 г.)");
  }

  @Test
  void a_term_start_in_the_middle_of_a_week_cuts_the_days_before_it() {
    LocalDate wednesday = LocalDate.of(2026, 9, 16);
    Lesson first = lesson().weeks(WeekSet.range(1, 1)).at(WEDNESDAY, 3).in(HALL).build();

    assertThat(LessonCancellations.whyNotHeld(tuesday, TUESDAY_1, wednesday, NO_FREE_DAYS))
        .hasValueSatisfying(reason -> assertThat(reason).contains("преди началото на семестъра"));
    // The first teaching day itself is held, and the next Tuesday is already in week 2.
    assertThat(LessonCancellations.whyNotHeld(first, wednesday, wednesday, NO_FREE_DAYS)).isEmpty();
    Lesson second = lesson().weeks(WeekSet.range(2, 2)).at(TUESDAY, 3).in(HALL).build();
    assertThat(LessonCancellations.whyNotHeld(second, TUESDAY_2, wednesday, NO_FREE_DAYS))
        .isEmpty();
  }

  @Test
  void an_odd_week_class_is_not_held_in_an_even_week() {
    Lesson odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(TUESDAY, 3).in(HALL).build();
    assertThat(why(odd, TUESDAY_1)).isEmpty();
    assertThat(why(odd, TUESDAY_2))
        .contains("Занятието не се провежда в седмица 2 (22.09.2026 г.)");
  }

  @Test
  void no_class_is_held_after_its_last_week() {
    assertThat(why(tuesday, TUESDAY_1.plusWeeks(14))).isEmpty();
    assertThat(why(tuesday, TUESDAY_1.plusWeeks(15)))
        .hasValueSatisfying(reason -> assertThat(reason).contains("седмица 16"));
    assertThat(why(tuesday, TUESDAY_1.plusWeeks(52))).isPresent();
  }

  @Test
  void a_non_teaching_day_is_named_from_its_first_to_its_last_day() {
    Lesson monday = lesson().at(MONDAY, 3).in(HALL).build();
    AcademicCalendar calendar =
        new AcademicCalendar(
            List.of(new NonTeachingDay("Ваканция", TUESDAY_1, LocalDate.of(2026, 9, 21))));

    assertThat(LessonCancellations.whyNotHeld(tuesday, TUESDAY_1, TERM_START, calendar))
        .contains("15.09.2026 г. е неучебен ден: Ваканция");
    assertThat(
            LessonCancellations.whyNotHeld(monday, LocalDate.of(2026, 9, 21), TERM_START, calendar))
        .contains("21.09.2026 г. е неучебен ден: Ваканция");
    assertThat(LessonCancellations.whyNotHeld(monday, TERM_START, TERM_START, calendar)).isEmpty();
    assertThat(LessonCancellations.whyNotHeld(tuesday, TUESDAY_2, TERM_START, calendar)).isEmpty();
  }

  @Test
  void a_record_applies_only_at_the_hour_it_was_made_for() {
    assertThat(LessonCancellations.whyNotApplied(markedAt(3), tuesday, TERM_START, NO_FREE_DAYS))
        .isEmpty();
    assertThat(LessonCancellations.whyNotApplied(markedAt(5), tuesday, TERM_START, NO_FREE_DAYS))
        .contains("Занятието вече започва в 09:15, а е отбелязано за 11:15");
  }

  @Test
  void a_record_of_a_class_that_is_not_held_gives_that_reason() {
    assertThat(LessonCancellations.whyNotApplied(markedAt(3), null, TERM_START, NO_FREE_DAYS))
        .contains("Няма такова занятие в разписа");
    Lesson moved = lesson().at(MONDAY, 5).in(HALL).build();
    assertThat(LessonCancellations.whyNotApplied(markedAt(3), moved, TERM_START, NO_FREE_DAYS))
        .contains("Денят на занятието е понеделник, а 15.09.2026 г. е вторник");
  }
}
