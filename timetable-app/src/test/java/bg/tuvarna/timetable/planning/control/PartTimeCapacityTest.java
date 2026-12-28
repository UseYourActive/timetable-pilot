package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class PartTimeCapacityTest {

  /** The period of the official sheets: 17 teaching dates, 34 three-hour blocks. */
  private static final PartTimePeriod PERIOD =
      new PartTimePeriod(
              LocalDate.of(2026, 8, 31),
              LocalDate.of(2026, 9, 19),
              Set.of(LocalDate.of(2026, 9, 7)))
          .withTermStart(LocalDate.of(2026, 9, 14));

  private static List<Lesson> sessions(int count) {
    return sessions(T1, count);
  }

  private static List<Lesson> sessions(Teacher teacher, int count) {
    return IntStream.range(0, count)
        .mapToObj(i ->
            lesson()
                .teacher(teacher)
                .groups(OTHER)
                .hours(3)
                .on(LocalDate.of(2026, 9, 1), 2)
                .build())
        .toList();
  }

  @Test
  void a_teacher_with_more_sessions_than_blocks_is_short() {
    assertThat(PartTimeCapacity.of(sessions(35), List.of(PERIOD)))
        .containsExactly(new PartTimeCapacity.Shortfall(T1, 35, 34));
  }

  @Test
  void a_teacher_with_one_session_per_block_is_not_short() {
    assertThat(PartTimeCapacity.of(sessions(34), List.of(PERIOD))).isEmpty();
  }

  @Test
  void a_weekly_class_in_a_term_week_takes_a_block() {
    List<Lesson> lessons = new ArrayList<>(sessions(34));
    lessons.add(lesson().teacher(T1).hours(2).at(DayOfWeek.MONDAY, 2).build());
    assertThat(PartTimeCapacity.of(lessons, List.of(PERIOD)))
        .containsExactly(new PartTimeCapacity.Shortfall(T1, 34, 33));
  }

  @Test
  void a_weekly_class_outside_its_weeks_leaves_the_block_free() {
    List<Lesson> lessons = new ArrayList<>(sessions(34));
    lessons.add(
        lesson()
            .teacher(T1)
            .hours(2)
            .weeks(WeekSet.fullTerm().evenWeeks())
            .at(DayOfWeek.MONDAY, 2)
            .build());
    lessons.add(lesson().teacher(T2).hours(2).at(DayOfWeek.TUESDAY, 2).build());
    assertThat(PartTimeCapacity.of(lessons, List.of(PERIOD))).isEmpty();
  }

  private static Teacher absent(LocalTime from, LocalTime to) {
    return T1.withAbsences(
        List.of(new DatedAbsence(T1.id(), LocalDate.of(2026, 9, 9), from, to, "ДИ")));
  }

  @Test
  void an_absence_before_the_term_takes_the_block_it_overlaps() {
    Teacher teacher = absent(LocalTime.of(14, 0), LocalTime.of(15, 0));
    assertThat(PartTimeCapacity.of(sessions(teacher, 34), List.of(PERIOD)))
        .containsExactly(new PartTimeCapacity.Shortfall(teacher, 34, 33));
    assertThat(PartTimeCapacity.of(sessions(teacher, 33), List.of(PERIOD))).isEmpty();
  }

  @Test
  void an_absence_without_hours_takes_both_blocks_of_its_date() {
    Teacher teacher = absent(LocalTime.MIN, LocalTime.MAX);
    assertThat(PartTimeCapacity.of(sessions(teacher, 34), List.of(PERIOD)))
        .containsExactly(new PartTimeCapacity.Shortfall(teacher, 34, 32));
  }

  @Test
  void an_absence_counts_without_a_known_term_start_and_not_between_the_blocks() {
    PartTimePeriod noTerm = new PartTimePeriod(PERIOD.start(), PERIOD.end(), PERIOD.holidays());
    Teacher morning = absent(LocalTime.of(8, 0), LocalTime.of(9, 0));
    assertThat(PartTimeCapacity.of(sessions(morning, 34), List.of(noTerm)))
        .containsExactly(new PartTimeCapacity.Shortfall(morning, 34, 33));
    Teacher noon = absent(LocalTime.of(11, 0), LocalTime.of(14, 15));
    assertThat(PartTimeCapacity.of(sessions(noon, 34), List.of(noTerm))).isEmpty();
  }

  @Test
  void without_a_period_nothing_is_short() {
    assertThat(PartTimeCapacity.of(sessions(35), List.of())).isEmpty();
  }

  @Test
  void unplaced_part_time_classes_count_and_the_shortfall_explains_the_teacher_rules_only() {
    List<LessonSpec> specs =
        IntStream.range(0, 35)
            .mapToObj(i -> lesson().teacher(T1).groups(OTHER).hours(3).spec())
            .toList();
    Timetable timetable =
        ProblemBuilder.build(
            List.of(),
            specs,
            PERIOD,
            List.of(),
            List.of(T1),
            List.of(),
            ConstraintWeights.defaults().overrides());
    ViolationSummary conflict =
        new ViolationSummary(Rule.TEACHER_CONFLICT, true, 1, "-1hard", List.of());
    ViolationSummary blocked =
        new ViolationSummary(Rule.TEACHER_UNAVAILABLE, true, 1, "-1hard", List.of());
    ViolationSummary gaps = new ViolationSummary(Rule.STUDENT_GAPS, false, 1, "-1soft", List.of());

    List<ViolationSummary> explained =
        PartTimeCapacity.explain(List.of(conflict, blocked, gaps), timetable);

    assertThat(explained.get(0).causes())
        .containsExactly(
            "ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ: 35 задочни занятия, а свободните 3-часови блока в периода са 34");
    assertThat(explained.get(1).causes()).isEqualTo(explained.get(0).causes());
    assertThat(explained.get(2).causes()).isEmpty();
  }

  @Test
  void every_part_time_session_of_the_sample_can_be_planned_and_the_short_teachers_are_known()
      throws java.io.IOException {
    ImportResult sample =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    Timetable problem =
        ProblemBuilder.build(
            sample.lessons(),
            sample.partTimeLessons(),
            PERIOD,
            sample.absences(),
            sample.teachers(),
            Fixtures.rooms(),
            ConstraintWeights.defaults().overrides());

    List<Lesson> partTime =
        problem.getLessons().stream()
            .filter(lesson -> lesson.getCandidateTimeslots().getFirst().isDated())
            .toList();
    assertThat(sample.counts().partTimeRows()).isEqualTo(41);
    assertThat(partTime)
        .hasSize(sample.partTimeLessons().size())
        .allSatisfy(lesson -> {
          assertThat(lesson.getCandidateTimeslots()).hasSize(34);
          assertThat(lesson.getCandidateRooms()).isNotEmpty();
        });
    assertThat(PartTimeCapacity.of(problem.getLessons(), problem.getPartTimePeriods()))
        .extracting(
            s -> s.teacher().name(),
            PartTimeCapacity.Shortfall::sessions,
            PartTimeCapacity.Shortfall::freeBlocks)
        .containsExactly(
            // 29 blocks without the absences of 12.09 (whole day), 14.09 and 15.09 (afternoon).
            org.assertj.core.groups.Tuple.tuple("Ирена Петрова Иванова", 32, 25),
            org.assertj.core.groups.Tuple.tuple("Герман Петев Копчев", 35, 34));
  }
}
