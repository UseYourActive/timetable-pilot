package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Move;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.RuleChange;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ViolationExplainerTest {

  private static final SolutionManager<Timetable, HardSoftScore> SOLUTIONS =
      SolutionManager.create(
          SolverFactory.create(
              new SolverConfig()
                  .withSolutionClass(Timetable.class)
                  .withEntityClasses(Lesson.class)
                  .withConstraintProviderClass(TimetableConstraintProvider.class)));

  @Test
  void the_explanation_names_the_ignored_wishes() {
    bg.tuvarna.timetable.planning.entity.Teacher wishes =
        T1.withAvailability(
            List.of(
                new bg.tuvarna.timetable.planning.entity.AvailabilitySlot(
                    DayOfWeek.TUESDAY,
                    5,
                    bg.tuvarna.timetable.planning.entity.Availability.UNWANTED)));
    Lesson ignored = lesson().teacher(wishes).groups(A).in(HALL).at(DayOfWeek.TUESDAY, 5).build();
    Timetable timetable =
        new Timetable(
            bg.tuvarna.timetable.planning.entity.TimeGrid.timeslots(),
            List.of(HALL),
            List.of(A),
            List.of(wishes),
            new ArrayList<>(List.of(ignored)),
            ConstraintWeights.defaults().overrides());

    ViolationSummary summary =
        ViolationExplainer.explain(SOLUTIONS.analyze(timetable)).stream()
            .filter(v -> v.rule() == Rule.TEACHER_PREFERENCE)
            .findFirst()
            .orElseThrow();

    assertThat(summary.hard()).isFalse();
    assertThat(summary.matches()).isEqualTo(1);
    assertThat(summary.examples())
        .singleElement()
        .asString()
        .contains("Желание на ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ: нежелан вторник 5. час (11:15)");
  }

  @Test
  void a_move_into_a_conflict_lists_that_rule_as_worse_and_unchanged_rules_not_at_all() {
    Lesson first = lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 1).build();
    Lesson second = lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.TUESDAY, 1).build();
    Timetable timetable =
        new Timetable(
            bg.tuvarna.timetable.planning.entity.TimeGrid.timeslots(),
            List.of(HALL),
            List.of(A),
            List.of(T1),
            new ArrayList<>(List.of(first, second)),
            ConstraintWeights.defaults().overrides());
    var before = SOLUTIONS.analyze(timetable);

    Moves.apply(timetable, new Move(second.getId(), new Timeslot(DayOfWeek.MONDAY, 1), null, 0));
    var after = SOLUTIONS.analyze(timetable);

    List<RuleChange> changes = ViolationExplainer.changes(before, after);
    assertThat(changes)
        .extracting(RuleChange::rule)
        .contains(Rule.TEACHER_CONFLICT, Rule.ROOM_CONFLICT, Rule.STUDENT_GROUP_CONFLICT)
        .doesNotContain(Rule.LUNCH_BREAK);
    RuleChange teacher =
        changes.stream().filter(c -> c.rule() == Rule.TEACHER_CONFLICT).findFirst().orElseThrow();
    assertThat(teacher.worse()).isTrue();
    assertThat(teacher.hard()).isTrue();
    assertThat(teacher.matchesBefore()).isZero();
    assertThat(teacher.matches()).isEqualTo(1);
    assertThat(teacher.scoreBefore()).isEqualTo("0");
    assertThat(teacher.score()).isEqualTo("-1hard");
    assertThat(teacher.examples().getFirst()).contains("понеделник 07:15");
    assertThat(changes.getFirst().worse()).isTrue();

    List<RuleChange> back = ViolationExplainer.changes(after, before);
    // Moving the class back leaves one class on Monday and one on Tuesday: R17 twice, weight 1
    // here, so -2soft. Every other rule gets better.
    assertThat(back)
        .filteredOn(RuleChange::worse)
        .singleElement()
        .satisfies(change -> {
          assertThat(change.rule()).isEqualTo(Rule.SINGLE_CLASS_DAY);
          assertThat(change.scoreBefore()).isEqualTo("0");
          assertThat(change.score()).isEqualTo("-2soft");
        });
    assertThat(back)
        .filteredOn(change -> change.rule() == Rule.TEACHER_CONFLICT)
        .singleElement()
        .satisfies(change -> assertThat(change.examples()).isEmpty());
  }

  @Test
  void a_day_over_its_limit_names_the_limit_that_applied() {
    List<Lesson> lessons = new ArrayList<>();
    for (int hour : new int[] {1, 3, 7, 9}) {
      lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.TUESDAY, hour).build());
    }
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).hours(1).at(DayOfWeek.TUESDAY, 11).build());
    Timetable timetable =
        new Timetable(
            bg.tuvarna.timetable.planning.entity.TimeGrid.timeslots(),
            List.of(HALL),
            List.of(A),
            List.of(T1),
            lessons,
            ConstraintWeights.defaults().overrides());

    ViolationSummary standard = maxDailyHours(timetable);
    assertThat(standard.score()).isEqualTo("-3hard");
    assertThat(standard.examples())
        .containsExactly(A + " – вторник: 9 ч., граница 6 ч. (по подразбиране)");

    timetable.setDailyHoursLimits(
        new DailyHoursLimits(
            6, List.of(new DailyHoursLimits.Limit("Софтуерни и интернет технологии", 1, 8))));
    ViolationSummary own = maxDailyHours(timetable);
    assertThat(own.score()).isEqualTo("-1hard");
    assertThat(own.examples())
        .containsExactly(A + " – вторник: 9 ч., граница 8 ч. (на специалността)");
  }

  @Test
  void a_day_with_a_single_class_names_subgroup_and_day() {
    Lesson only = lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.WEDNESDAY, 5).build();

    ViolationSummary summary =
        ViolationExplainer.explain(SOLUTIONS.analyze(single(only, ConstraintWeights.defaults())))
            .stream()
            .filter(v -> v.rule() == Rule.SINGLE_CLASS_DAY)
            .findFirst()
            .orElseThrow();

    assertThat(summary.hard()).isFalse();
    assertThat(summary.matches()).isEqualTo(1);
    assertThat(summary.examples()).containsExactly(A + " – сряда: само едно занятие");
  }

  @Test
  void single_class_days_cost_the_weight_and_nothing_when_the_rule_is_off() {
    Lesson only = lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.WEDNESDAY, 5).build();

    assertThat(SOLUTIONS.analyze(single(only, singleClassDay(Rule.Level.SOFT))).score())
        .isEqualTo(HardSoftScore.ofSoft(-7));
    assertThat(SOLUTIONS.analyze(single(only, singleClassDay(Rule.Level.OFF))).score())
        .isEqualTo(HardSoftScore.ZERO);
  }

  @Test
  void a_short_night_names_subgroup_and_both_days() {
    ViolationSummary summary =
        ViolationExplainer.explain(
                SOLUTIONS.analyze(timetable(ConstraintWeights.defaults(), shortNight())))
            .stream()
            .filter(v -> v.rule() == Rule.SHORT_NIGHT)
            .findFirst()
            .orElseThrow();

    assertThat(summary.hard()).isFalse();
    assertThat(summary.matches()).isEqualTo(1);
    assertThat(summary.examples())
        .containsExactly(A + " – понеделник: край в 19:00 или по-късно, вторник: начало в 7:15");
  }

  @Test
  void short_nights_cost_the_weight_and_nothing_when_the_rule_is_off() {
    // R7 and R17 are off here, because each of the two days has a single lecture
    assertThat(SOLUTIONS.analyze(timetable(onlyShortNight(Rule.Level.SOFT), shortNight())).score())
        .isEqualTo(HardSoftScore.ofSoft(-7));
    assertThat(SOLUTIONS.analyze(timetable(onlyShortNight(Rule.Level.OFF), shortNight())).score())
        .isEqualTo(HardSoftScore.ZERO);
  }

  private static ConstraintWeights onlyShortNight(Rule.Level level) {
    var off = new ConstraintWeights.Setting(Rule.Level.OFF, 1);
    return new ConstraintWeights(
        Map.of(
            Rule.SHORT_NIGHT.id(),
            new ConstraintWeights.Setting(level, 7),
            Rule.SINGLE_CLASS_DAY.id(),
            off,
            Rule.LECTURES_ONLY_DAY.id(),
            off));
  }

  /** Monday 17:15–19:00 and Tuesday 7:15. */
  private static Lesson[] shortNight() {
    return new Lesson[] {
      lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 11).build(),
      lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.TUESDAY, 1).build()
    };
  }

  private static List<String> buildingChange(Lesson first, Lesson second) {
    ViolationSummary summary =
        ViolationExplainer.explain(
                SOLUTIONS.analyze(timetable(ConstraintWeights.defaults(), first, second)))
            .stream()
            .filter(v -> v.rule() == Rule.BUILDING_CHANGE)
            .findFirst()
            .orElseThrow();
    assertThat(summary.hard()).isFalse();
    assertThat(summary.matches()).isEqualTo(1);
    return summary.examples();
  }

  /** Tuesday 7:15 in 608 Е. */
  private static LessonMother inE() {
    return lesson().teacher(T1).in(HALL).at(DayOfWeek.TUESDAY, 1);
  }

  /** Tuesday 9:15 in 305 ТВ with another teacher. */
  private static LessonMother inTv() {
    Room room = new Room("305 ТВ", RoomType.SEMINAR_ROOM, 60, true, true, null);
    return lesson().teacher(T2).in(room).at(DayOfWeek.TUESDAY, 3);
  }

  @Test
  void a_change_of_building_names_the_subgroup_the_day_and_both_rooms() {
    assertThat(buildingChange(inE().build(), inTv().build()))
        .containsExactly(A + " – вторник: 305 ТВ, след 608 Е");
  }

  @Test
  void a_change_of_building_names_three_subgroups_and_counts_the_others() {
    StudentGroup third = LessonMother.group("2", "б");
    StudentGroup[] three = {A, B, OTHER};
    StudentGroup[] five = {A, B, OTHER, third, LessonMother.group("3", "а")};

    assertThat(buildingChange(inE().groups(three).build(), inTv().groups(three).build()))
        .containsExactly(A + ", " + B + ", " + OTHER + " – вторник: 305 ТВ, след 608 Е");
    assertThat(buildingChange(inE().groups(five).build(), inTv().groups(five).build()))
        .containsExactly(A + ", " + B + ", " + OTHER + " и още 2 – вторник: 305 ТВ, след 608 Е");
  }

  @Test
  void a_change_of_building_names_the_teacher_of_both_classes() {
    assertThat(buildingChange(inE().build(), inTv().teacher(T1).build()))
        .containsExactly(A + ", " + T1.name() + " – вторник: 305 ТВ, след 608 Е");
    assertThat(buildingChange(inE().build(), inTv().teacher(T1).groups(B).build()))
        .containsExactly(T1.name() + " – вторник: 305 ТВ, след 608 Е");
  }

  @Test
  void changes_of_building_cost_the_weight_and_nothing_when_the_rule_is_off() {
    // R7 is off here, because the day has lectures only
    assertThat(changeOfBuilding(Rule.Level.SOFT)).isEqualTo(HardSoftScore.ofSoft(-7));
    assertThat(changeOfBuilding(Rule.Level.OFF)).isEqualTo(HardSoftScore.ZERO);
  }

  private static HardSoftScore changeOfBuilding(Rule.Level level) {
    ConstraintWeights weights =
        new ConstraintWeights(
            Map.of(
                Rule.BUILDING_CHANGE.id(),
                new ConstraintWeights.Setting(level, 7),
                Rule.LECTURES_ONLY_DAY.id(),
                new ConstraintWeights.Setting(Rule.Level.OFF, 1)));
    return SOLUTIONS.analyze(timetable(weights, inE().build(), inTv().build())).score();
  }

  /** Classes of two hours one after the other from 7:15 on. */
  private static List<Lesson> longDay(Teacher teacher, DayOfWeek day, int classes) {
    List<Lesson> lessons = new ArrayList<>();
    for (int i = 0; i < classes; i++) {
      lessons.add(lesson().teacher(teacher).in(HALL).at(day, 1 + 2 * i).build());
    }
    return lessons;
  }

  @Test
  void a_long_day_names_teacher_day_hours_and_limit_in_order() {
    List<Lesson> lessons = new ArrayList<>();
    lessons.addAll(longDay(T1, DayOfWeek.WEDNESDAY, 5));
    lessons.addAll(longDay(T1, DayOfWeek.MONDAY, 6));
    lessons.addAll(longDay(T1, DayOfWeek.TUESDAY, 4));
    lessons.addAll(longDay(T2, DayOfWeek.FRIDAY, 5));

    ViolationSummary summary =
        ViolationExplainer.explain(
                SOLUTIONS.analyze(
                    timetable(ConstraintWeights.defaults(), lessons.toArray(Lesson[]::new))))
            .stream()
            .filter(v -> v.rule() == Rule.TEACHER_DAILY_HOURS)
            .findFirst()
            .orElseThrow();

    assertThat(summary.hard()).isFalse();
    assertThat(summary.matches()).isEqualTo(3);
    assertThat(summary.score()).isEqualTo("-8soft");
    assertThat(summary.examples())
        .containsExactly(
            // the most expensive day first, then by name and day
            T1.name() + " – понеделник: 12 ч., граница 8 ч.",
            T2.name() + " – петък: 10 ч., граница 8 ч.",
            T1.name() + " – сряда: 10 ч., граница 8 ч.");
  }

  @Test
  void long_days_cost_the_weight_and_nothing_when_the_rule_is_off() {
    assertThat(longDayScore(Rule.Level.SOFT)).isEqualTo(HardSoftScore.ofSoft(-14));
    assertThat(longDayScore(Rule.Level.OFF)).isEqualTo(HardSoftScore.ZERO);
  }

  /** The score of a day of 10 hours with only R20, at that level and weight 7. */
  private static HardSoftScore longDayScore(Rule.Level level) {
    Map<String, ConstraintWeights.Setting> settings = new HashMap<>();
    for (Rule rule : Rule.values()) {
      settings.put(rule.id(), new ConstraintWeights.Setting(Rule.Level.OFF, 1));
    }
    settings.put(Rule.TEACHER_DAILY_HOURS.id(), new ConstraintWeights.Setting(level, 7));
    Lesson[] day = longDay(T1, DayOfWeek.WEDNESDAY, 5).toArray(Lesson[]::new);
    return SOLUTIONS.analyze(timetable(new ConstraintWeights(settings), day)).score();
  }

  private static ConstraintWeights singleClassDay(Rule.Level level) {
    return new ConstraintWeights(
        Map.of(Rule.SINGLE_CLASS_DAY.id(), new ConstraintWeights.Setting(level, 7)));
  }

  private static Timetable single(Lesson lesson, ConstraintWeights weights) {
    return timetable(weights, lesson);
  }

  private static Timetable timetable(ConstraintWeights weights, Lesson... lessons) {
    return new Timetable(
        bg.tuvarna.timetable.planning.entity.TimeGrid.timeslots(),
        List.of(HALL),
        List.of(A),
        List.of(T1),
        new ArrayList<>(List.of(lessons)),
        weights.overrides());
  }

  private static ViolationSummary maxDailyHours(Timetable timetable) {
    return ViolationExplainer.explain(SOLUTIONS.analyze(timetable)).stream()
        .filter(v -> v.rule() == Rule.MAX_DAILY_HOURS)
        .findFirst()
        .orElseThrow();
  }

  @Test
  void lists_hard_violations_first_with_readable_examples() {
    List<Lesson> lessons = new ArrayList<>();
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 1).build());
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 1).build());
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 9).build());
    Timetable timetable =
        new Timetable(
            bg.tuvarna.timetable.planning.entity.TimeGrid.timeslots(),
            List.of(HALL),
            List.of(A),
            List.of(T1),
            lessons,
            ConstraintWeights.defaults().overrides());

    List<ViolationSummary> violations = ViolationExplainer.explain(SOLUTIONS.analyze(timetable));

    assertThat(violations).isNotEmpty();
    assertThat(violations.getFirst().hard()).isTrue();
    assertThat(violations.getLast().hard()).isFalse();
    assertThat(violations)
        .extracting(ViolationSummary::rule)
        .contains(
            Rule.ROOM_CONFLICT,
            Rule.TEACHER_CONFLICT,
            Rule.STUDENT_GROUP_CONFLICT,
            Rule.TEACHER_GAPS);
    ViolationSummary room =
        violations.stream().filter(v -> v.rule() == Rule.ROOM_CONFLICT).findFirst().orElseThrow();
    assertThat(room.matches()).isEqualTo(1);
    assertThat(room.score()).isEqualTo("-1hard");
    assertThat(room.examples().getFirst())
        .contains("л. Тест", "понеделник 07:15", "608 Е", "↔", "1к. 1а");
    ViolationSummary gaps =
        violations.stream().filter(v -> v.rule() == Rule.TEACHER_GAPS).findFirst().orElseThrow();
    assertThat(gaps.examples().getFirst()).contains("понеделник", "[л. Тест 07:15");
  }

  @Test
  void the_contributions_of_the_listed_rules_add_up_to_the_score_of_the_timetable() {
    List<Lesson> lessons = new ArrayList<>();
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 1).build());
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 1).build());
    lessons.add(lesson().teacher(T1).groups(A).in(HALL).at(DayOfWeek.MONDAY, 9).build());
    ConstraintWeights weights =
        new ConstraintWeights(
            Map.of(
                Rule.TEACHER_CONFLICT.id(),
                new ConstraintWeights.Setting(Rule.Level.HARD, 5),
                Rule.TEACHER_GAPS.id(),
                new ConstraintWeights.Setting(Rule.Level.SOFT, 3)));
    Timetable timetable =
        new Timetable(
            bg.tuvarna.timetable.planning.entity.TimeGrid.timeslots(),
            List.of(HALL),
            List.of(A),
            List.of(T1),
            lessons,
            weights.overrides());
    var analysis = SOLUTIONS.analyze(timetable);

    List<ViolationSummary> violations = ViolationExplainer.explain(analysis);

    HardSoftScore sum =
        violations.stream()
            .map(ViolationExplainerTest::contribution)
            .reduce(HardSoftScore.ZERO, HardSoftScore::add);
    assertThat(sum).isEqualTo(analysis.score());
    assertThat(violations)
        .filteredOn(ViolationSummary::hard)
        .extracting(ViolationSummary::rule)
        .contains(Rule.ROOM_CONFLICT, Rule.TEACHER_CONFLICT, Rule.STUDENT_GROUP_CONFLICT);
    assertThat(violations)
        .filteredOn(violation -> !violation.hard())
        .extracting(ViolationSummary::rule)
        .contains(Rule.TEACHER_GAPS, Rule.STUDENT_GAPS);
    // Every contribution is negative, so a rule missing from the list changes the sum.
    assertThat(violations)
        .allSatisfy(v -> assertThat(contribution(v)).isLessThan(HardSoftScore.ZERO));
  }

  /** The score as the list shows it, such as "-5hard" or "-3soft"; a level of zero is left out. */
  private static HardSoftScore contribution(ViolationSummary violation) {
    int hard = 0;
    int soft = 0;
    for (String part : violation.score().split("/")) {
      if (part.endsWith("hard")) {
        hard = Integer.parseInt(part.substring(0, part.length() - "hard".length()));
      } else {
        soft = Integer.parseInt(part.substring(0, part.length() - "soft".length()));
      }
    }
    return HardSoftScore.of(hard, soft);
  }

  @Test
  void describes_other_facts_plainly() {
    assertThat(ViolationExplainer.describeFact(DayOfWeek.FRIDAY)).isEqualTo("петък");
    assertThat(ViolationExplainer.describeFact(42)).isEqualTo("42");
    assertThat(ViolationExplainer.describeFact(List.of("x"))).isEqualTo("[x]");
    Lesson unplaced = new Lesson(lesson().spec(), List.of(HALL));
    assertThat(ViolationExplainer.describeFact(unplaced)).doesNotContain("–");
    assertThat(ViolationExplainer.describeFact(List.of(unplaced))).startsWith("[");
    ConstraintJustification custom =
        new ConstraintJustification() {
          @Override
          public String toString() {
            return "custom";
          }
        };
    assertThat(ViolationExplainer.describe(custom)).isEqualTo("custom");
  }
}
