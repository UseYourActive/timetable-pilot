package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.TUESDAY;
import static java.time.DayOfWeek.WEDNESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Substitution;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** A teacher's dated absence needs a substitute for the classes it overlaps. */
class SubstitutionsTest {

  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 14); // Monday, week 1

  private final Lesson tuesdayMorning = lesson().teacher(T1).at(TUESDAY, 3).in(HALL).build();
  private final Lesson tuesdayEvening = lesson().teacher(T1).at(TUESDAY, 11).in(HALL).build();
  private final Lesson oddWeeksOnly =
      lesson().teacher(T1).weeks(WeekSet.fullTerm().oddWeeks()).at(WEDNESDAY, 3).in(HALL).build();
  private final Lesson otherTeacher = lesson().teacher(T2).at(TUESDAY, 3).in(HALL).build();

  private List<Substitution> find(DatedAbsence... absences) {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL),
            List.of(),
            List.of(T1, T2),
            new ArrayList<>(List.of(tuesdayMorning, tuesdayEvening, oddWeeksOnly, otherTeacher)),
            ConstraintWeights.defaults().overrides());
    return Substitutions.find(timetable, List.of(absences), TERM_START);
  }

  private static DatedAbsence absent(LocalDate date, int fromHour, int toHour) {
    return new DatedAbsence(
        "t1", date, LocalTime.of(fromHour, 0), LocalTime.of(toHour, 0), "Комисия");
  }

  @Test
  void classes_overlapping_the_absence_need_a_substitute() {
    List<Substitution> needs = find(absent(LocalDate.of(2026, 9, 15), 9, 17)); // Tuesday, week 1
    assertThat(needs).hasSize(1);
    assertThat(needs.getFirst().lesson()).isSameAs(tuesdayMorning);
    assertThat(needs.getFirst().week()).isEqualTo(1);
    assertThat(needs.getFirst().teacherName()).isEqualTo(T1.name());
  }

  @Test
  void a_whole_day_absence_covers_every_class_that_day() {
    DatedAbsence day =
        new DatedAbsence("t1", LocalDate.of(2026, 9, 22), LocalTime.MIN, LocalTime.MAX, "");
    assertThat(find(day))
        .extracting(Substitution::lesson)
        .containsExactly(tuesdayMorning, tuesdayEvening);
  }

  @Test
  void alternate_week_classes_only_count_in_their_weeks() {
    assertThat(find(absent(LocalDate.of(2026, 9, 16), 9, 17)).getFirst().lesson())
        .isSameAs(oddWeeksOnly);
    Substitution even = find(absent(LocalDate.of(2026, 9, 23), 9, 17)).getFirst(); // week 2
    assertThat(even.lesson()).isNull();
    assertThat(even.week()).isEqualTo(2);
  }

  @Test
  void absences_outside_the_term_are_listed_without_classes() {
    Substitution before = find(absent(LocalDate.of(2026, 9, 9), 9, 17)).getFirst();
    assertThat(before.week()).isZero();
    assertThat(before.lesson()).isNull();
    Substitution far = find(absent(LocalDate.of(2027, 9, 9), 9, 17)).getFirst();
    assertThat(far.week()).isZero();
  }

  @Test
  void a_part_time_class_is_found_on_its_date_before_the_term() {
    Lesson saturday = partTime(LocalDate.of(2026, 9, 5), 2);
    assertThat(findIn(List.of(saturday), absent(LocalDate.of(2026, 9, 5), 8, 12)))
        .singleElement()
        .satisfies(need -> {
          assertThat(need.lesson()).isSameAs(saturday);
          assertThat(need.week()).isZero();
        });
  }

  @Test
  void a_part_time_class_is_found_on_its_date_after_the_last_week() {
    Lesson late = partTime(LocalDate.of(2027, 9, 9), 2);
    assertThat(findIn(List.of(late), absent(LocalDate.of(2027, 9, 9), 8, 12)))
        .extracting(Substitution::lesson)
        .containsExactly(late);
  }

  @Test
  void a_part_time_class_is_not_found_on_another_date_of_its_weekday() {
    Lesson saturday = partTime(LocalDate.of(2026, 9, 5), 2);
    assertThat(findIn(List.of(saturday), absent(LocalDate.of(2026, 10, 10), 8, 12)))
        .singleElement()
        .satisfies(need -> {
          assertThat(need.lesson()).isNull();
          assertThat(need.week()).isEqualTo(4);
        });
    assertThat(findIn(List.of(saturday), absent(LocalDate.of(2026, 8, 29), 8, 12)))
        .singleElement()
        .satisfies(need -> {
          assertThat(need.lesson()).isNull();
          assertThat(need.week()).isZero();
        });
  }

  @Test
  void a_part_time_class_at_other_hours_is_not_found() {
    // 8:15-11:00, in the term and before it
    for (LocalDate date : List.of(LocalDate.of(2026, 9, 5), LocalDate.of(2026, 9, 19))) {
      assertThat(findIn(List.of(partTime(date, 2)), absent(date, 11, 17)))
          .extracting(Substitution::lesson)
          .containsOnlyNulls()
          .hasSize(1);
    }
  }

  @Test
  void a_part_time_class_has_the_hours_of_the_part_time_grid() {
    // 11:15-13:00 on the part-time sheet; the same weekly hours end at 12:45.
    LocalDate date = LocalDate.of(2026, 9, 15);
    DatedAbsence atOne =
        new DatedAbsence("t1", date, LocalTime.of(12, 50), LocalTime.of(13, 15), "");
    Lesson dated = lesson().teacher(T1).on(date, 5).in(HALL).build();
    Lesson weekly = lesson().teacher(T1).at(TUESDAY, 5).in(HALL).build();
    assertThat(findIn(List.of(dated, weekly), atOne))
        .extracting(Substitution::lesson)
        .containsExactly(dated);
  }

  @Test
  void a_weekly_and_a_part_time_class_of_the_same_date_are_both_found() {
    LocalDate tuesday = LocalDate.of(2026, 9, 15);
    Lesson dated = partTime(tuesday, 8);
    Lesson nextTuesday = partTime(tuesday.plusWeeks(1), 8);
    assertThat(findIn(List.of(dated, nextTuesday, tuesdayMorning), absent(tuesday, 9, 17)))
        .extracting(Substitution::lesson)
        .containsExactly(tuesdayMorning, dated);
  }

  private static Lesson partTime(LocalDate date, int startHour) {
    return lesson().teacher(T1).hours(3).on(date, startHour).in(HALL).build();
  }

  private static List<Substitution> findIn(List<Lesson> lessons, DatedAbsence absence) {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL),
            List.of(),
            List.of(T1),
            new ArrayList<>(lessons),
            ConstraintWeights.defaults().overrides());
    return Substitutions.find(timetable, List.of(absence), TERM_START);
  }

  @Test
  void a_term_starting_mid_week_counts_from_that_week_s_monday() {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL),
            List.of(),
            List.of(T1),
            new ArrayList<>(List.of(tuesdayMorning)),
            ConstraintWeights.defaults().overrides());
    LocalDate wednesdayStart = LocalDate.of(2026, 9, 16);
    // The Tuesday before the first teaching day is outside the term...
    assertThat(
            Substitutions.find(
                    timetable, List.of(absent(LocalDate.of(2026, 9, 15), 9, 17)), wednesdayStart)
                .getFirst()
                .week())
        .isZero();
    // ...the next Tuesday is in week 2.
    assertThat(
            Substitutions.find(
                    timetable, List.of(absent(LocalDate.of(2026, 9, 22), 9, 17)), wednesdayStart)
                .getFirst()
                .week())
        .isEqualTo(2);
  }

  @Test
  void results_are_sorted_by_date_and_unknown_teachers_keep_their_id() {
    DatedAbsence unknown =
        new DatedAbsence(
            "ghost", LocalDate.of(2026, 9, 15), LocalTime.of(9, 0), LocalTime.of(10, 0), "");
    List<Substitution> needs =
        find(
            absent(LocalDate.of(2026, 9, 22), 9, 17),
            unknown,
            absent(LocalDate.of(2026, 9, 15), 9, 17));
    assertThat(needs).extracting(Substitution::date).isSorted();
    assertThat(needs).extracting(Substitution::teacherName).contains("ghost");
  }
}
