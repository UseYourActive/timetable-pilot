package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.solver.SolverFactory;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

/** The options of the manual benchmark {@link SampleSolveRun} (#220). */
class SampleSolveRunTest {

  private static StudentGroup group(String specialty, int course) {
    return new StudentGroup(specialty, course, "BULGARIAN", "1", "а");
  }

  @Test
  void without_the_property_the_limits_of_application_properties_apply() {
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);

    assertThat(limits.defaultHours()).isEqualTo(6);
    assertThat(limits.limits())
        .extracting(DailyHoursLimits.Limit::specialty)
        .containsExactly(
            "ЕОК",
            "ИКТ",
            "Изкуствен интелект",
            "Корабоводене",
            "Топлотехника и инвестиционно проектиране");
    assertThat(limits.limits()).allSatisfy(l -> assertThat(l.hours()).isEqualTo(7));
    assertThat(limits.hoursFor(group("Корабоводене", 4))).isEqualTo(7);
    assertThat(SampleSolveRun.describe(limits)).startsWith("default 6, ЕОК 1: 7");
  }

  @Test
  void the_old_limit_gives_six_hours_to_every_subgroup() {
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits("Корабоводене;4;6");

    assertThat(limits.hoursFor(group("Корабоводене", 4))).isEqualTo(6);
    assertThat(limits.hoursFor(group("ЕОК", 1))).isEqualTo(6);
    assertThat(SampleSolveRun.describe(limits)).isEqualTo("default 6, Корабоводене 4: 6");
  }

  @Test
  void an_unknown_specialty_stops_the_run_with_its_name() {
    assertThatThrownBy(() -> SampleSolveRun.dailyHoursLimits("Няма такава;1;7"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма такава");
  }

  @Test
  void the_limits_reach_the_problem() {
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);

    assertThat(SampleSolveRun.problem(result, limits).dailyHours()).isEqualTo(limits);
  }

  @Test
  void the_same_seed_and_step_limit_give_the_same_score() {
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);
    SolverFactory<Timetable> factory =
        SolverFactory.create(SampleSolveRun.solverConfig(Duration.ofSeconds(120), 1L, 200L));

    Timetable first = factory.buildSolver().solve(SampleSolveRun.problem(result, limits));
    Timetable second = factory.buildSolver().solve(SampleSolveRun.problem(result, limits));

    assertThat(first.getScore()).isNotNull().isEqualTo(second.getScore());
  }

  private static ImportResult imported(PerfokartaExport export) {
    return new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
  }

  private static Timetable problem(ImportResult result, boolean partTime) {
    return SampleSolveRun.problem(result, SampleSolveRun.dailyHoursLimits(null), partTime);
  }

  @Test
  void with_the_option_the_part_time_classes_are_planned_as_on_the_server() {
    ImportResult result = imported(Fixtures.sampleExport());
    Timetable problem = problem(result, SampleSolveRun.partTime("true"));

    assertThat(problem.getLessons()).hasSize(364);
    assertThat(SampleSolveRun.classes(problem)).isEqualTo("CLASSES 364: 251 weekly, 113 part-time");
    // 6 September is a Sunday, so only the moved holiday of 7 September takes a teaching date.
    assertThat(problem.getPartTimePeriods())
        .containsExactly(
            new PartTimePeriod(
                LocalDate.of(2026, 8, 31),
                LocalDate.of(2026, 9, 19),
                Set.of(LocalDate.of(2026, 9, 6), LocalDate.of(2026, 9, 7)),
                LocalDate.of(2026, 9, 14)));
    assertThat(problem.getPartTimePeriods().getFirst().teachingDates())
        .hasSize(17)
        .doesNotContain(LocalDate.of(2026, 9, 7));
    assertThat(problem.dailyHours()).isEqualTo(SampleSolveRun.dailyHoursLimits(null));
    // The whole day of 12.09 is one of the absences behind the 25 blocks in PartTimeCapacityTest.
    assertThat(problem.getLessons())
        .filteredOn(lesson -> lesson.getTeacher().name().equals("Ирена Петрова Иванова"))
        .isNotEmpty()
        .allMatch(lesson -> lesson.getTeacher().isAbsent(LocalDate.of(2026, 9, 12), 2, 3));
  }

  @Test
  void the_run_names_the_teachers_with_too_few_blocks() {
    ByteArrayOutputStream out = new ByteArrayOutputStream();

    SampleSolveRun.shortfalls(
        problem(imported(Fixtures.sampleExport()), true),
        new PrintStream(out, true, StandardCharsets.UTF_8));

    assertThat(out.toString(StandardCharsets.UTF_8).lines())
        .containsExactly(
            "SHORT 2 teachers without enough part-time blocks",
            "SHORT Ирена Петрова Иванова: 32 задочни занятия, а свободните 3-часови блока в"
                + " периода са 25",
            "SHORT Герман Петев Копчев: 35 задочни занятия, а свободните 3-часови блока в"
                + " периода са 34");
  }

  @ParameterizedTest
  @NullSource
  @ValueSource(strings = "false")
  void without_the_option_only_the_weekly_classes_are_planned(@Nullable String value) {
    ImportResult result = imported(Fixtures.sampleExport());
    Timetable problem = problem(result, SampleSolveRun.partTime(value));

    assertThat(problem.getLessons())
        .extracting(Lesson::getId)
        .containsExactlyElementsOf(result.lessons().stream().map(LessonSpec::id).toList());
    assertThat(SampleSolveRun.classes(problem)).isEqualTo("CLASSES 251: 251 weekly, 0 part-time");
    assertThat(problem.getPartTimePeriods()).isEmpty();
  }

  @ParameterizedTest
  @ValueSource(strings = {"yes", "TRUE", "1", ""})
  void a_wrong_part_time_value_stops_the_run_with_the_option_and_the_value(String wrong) {
    assertThatThrownBy(() -> SampleSolveRun.partTime(wrong))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("-Dpart-time: \"" + wrong + "\" is neither true nor false");
  }

  @Test
  void an_export_without_part_time_classes_has_none_with_the_option() throws IOException {
    PerfokartaExport university =
        Fixtures.mapper()
            .readValue(new File("../data/umo/zimen-export.json"), PerfokartaExport.class);
    Timetable problem = problem(imported(university), true);
    ByteArrayOutputStream out = new ByteArrayOutputStream();

    SampleSolveRun.shortfalls(problem, new PrintStream(out, true, StandardCharsets.UTF_8));

    assertThat(SampleSolveRun.classes(problem)).endsWith(" weekly, 0 part-time");
    assertThat(out.toString(StandardCharsets.UTF_8)).startsWith("SHORT 0 teachers");
  }

  private static Timetable timetable() {
    return ProblemBuilder.build(List.of(), List.of(), List.of(), ConstraintWeightOverrides.none());
  }

  @Test
  void without_the_property_there_are_no_marks() {
    assertThat(SampleSolveRun.marks(null, 30)).isEmpty();
    assertThat(SampleSolveRun.marks(" ", 30)).isEmpty();
  }

  @Test
  void marks_are_read_in_rising_order_without_repeats() {
    assertThat(SampleSolveRun.marks("20, 10,20,29", 30)).containsExactly(10L, 20L, 29L);
  }

  @ParameterizedTest
  @ValueSource(strings = {"0", "-5", "1.5", "abc", "30", "31", "99999999999999999999"})
  void a_wrong_mark_stops_the_run_with_its_name(String wrong) {
    assertThatThrownBy(() -> SampleSolveRun.marks("10," + wrong, 30))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(wrong);
  }

  @Test
  void an_empty_mark_between_commas_stops_the_run() {
    assertThatThrownBy(() -> SampleSolveRun.marks("10,,20", 30))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("\"\" is not a positive whole number");
  }

  @Test
  void each_mark_has_the_newest_timetable_found_by_then() {
    SampleSolveRun.Curve curve = new SampleSolveRun.Curve(List.of(10L, 20L));
    Timetable first = timetable();
    Timetable atTheMark = timetable();
    Timetable later = timetable();
    curve.improved(3_000, first);
    curve.improved(10_000, atTheMark);
    curve.improved(10_001, later);
    curve.improved(20_001, timetable());

    assertThat(curve.at(10)).isSameAs(atTheMark);
    assertThat(curve.at(20)).isSameAs(later);
  }

  @Test
  void a_mark_without_news_repeats_the_mark_before() {
    SampleSolveRun.Curve curve = new SampleSolveRun.Curve(List.of(10L, 20L));
    Timetable only = timetable();
    curve.improved(9_000, only);
    curve.improved(25_000, timetable());

    assertThat(curve.at(10)).isSameAs(only);
    assertThat(curve.at(20)).isSameAs(only);
  }

  @Test
  void a_mark_before_the_first_timetable_says_so() {
    SampleSolveRun.Curve curve = new SampleSolveRun.Curve(List.of(10L));
    curve.improved(12_000, timetable());
    ByteArrayOutputStream out = new ByteArrayOutputStream();

    curve.print(new PrintStream(out, true, StandardCharsets.UTF_8));

    assertThat(curve.at(10)).isNull();
    assertThat(out.toString(StandardCharsets.UTF_8)).startsWith("MARK 10 s: no timetable yet");
  }

  @Test
  void a_block_has_the_score_every_rule_and_the_gap_hours() {
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    Timetable problem = SampleSolveRun.problem(result, SampleSolveRun.dailyHoursLimits(null));
    ByteArrayOutputStream out = new ByteArrayOutputStream();

    SampleSolveRun.block("MARK 10 s", problem, new PrintStream(out, true, StandardCharsets.UTF_8));

    assertThat(out.toString(StandardCharsets.UTF_8))
        .startsWith("MARK 10 s: ")
        .contains("unplaced " + problem.getLessons().size())
        .contains(Arrays.stream(Rule.values()).map(Rule::id).toList())
        .contains("teacher gap hours", "group gap hours");
  }
}
