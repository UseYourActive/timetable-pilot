package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/** Putting the official timetable onto the classes of an import (#89). */
class OfficialTimetableTest {

  private static final String SPECIALTY = "Софтуерни и интернет технологии";

  /** A lab row; {@code official} is the JSON of its {@code _official}, or null for none. */
  private static String row(String group, int union, String official) {
    return """
    {"discipline": {"id": "d1", "name": "Програмиране"},
     "kurs": {"int": 1},
     "specialnost": {"id": "s1", "name": "%s"},
     "activity": {"name": "LAB_UPRAJNENIQ"},
     "group": "%s", "room": "", "multimediaPC": "не", "multimediaLaptop": "не",
     "unionNumber": %d, "weeks": "1-15", "studyForm": {"code": 1}%s}
    """
        .formatted(SPECIALTY, group, union, official == null ? "" : ", \"_official\": " + official);
  }

  private static String official(String day, int start, int hours, String room) {
    return "{\"day\": \"%s\", \"startHour\": %d, \"hours\": %d, \"room\": \"%s\"}"
        .formatted(day, start, hours, room);
  }

  private static String teacher(String id, String pkId, List<String> rows) {
    return """
    {"teacherId": "%s", "teacherName": "Преподавател %s", "departmentName": "СИТ",
     "years": [{"year": 2026, "perfokartas": [
       {"id": "%s", "semesterType": "ZIMEN", "studyForm": {"code": 1},
        "language": "BULGARIAN", "rows": [%s]}]}]}
    """
        .formatted(id, id, pkId, String.join(",", rows));
  }

  private static JsonNode export(List<String> teachers, boolean sport) throws Exception {
    String sportClasses =
        sport ? "[{\"specialty\": \"" + SPECIALTY + "\", \"course\": 1, \"group\": \"1\"}]" : "[]";
    return Fixtures.mapper()
        .readTree(
            "{\"teachers\": ["
                + String.join(",", teachers)
                + "], \"sportClasses\": "
                + sportClasses
                + "}");
  }

  /** pk1: every case of the mapping, one row each, and a sport class. */
  private static JsonNode cases() throws Exception {
    return export(
        List.of(
            teacher(
                "t1",
                "pk1",
                List.of(
                    row("1а", 0, official("TUESDAY", 3, 2, "НУК320")), // r0: lab
                    row("1б", 1, official("WEDNESDAY", 5, 2, "НУК320")), // r1: union, first
                    row("2а", 1, official("FRIDAY", 9, 2, "ТВ201")), // r2: union, ignored
                    row("2б", 0, official("MONDAY", 7, 2, "НУК999")), // r3: unknown room
                    row("3а", 0, official("MONDAY", 9, 2, "")), // r4: empty room
                    row("3б", 0, official("SUNDAY", 3, 2, "НУК320")), // r5: bad day
                    row("4а", 0, official("THURSDAY", 14, 2, "НУК320")), // r6: bad start
                    row("4б", 0, official("THURSDAY", 1, 3, "НУК320")), // r7: other length
                    row("5а", 0, null)))), // r8: no official
        true);
  }

  private static ImportResult assemble(JsonNode raw) throws Exception {
    PerfokartaExport export = Fixtures.mapper().treeToValue(raw, PerfokartaExport.class);
    return new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
  }

  private static OfficialTimetable.Result build(JsonNode raw) throws Exception {
    Timetable problem =
        SampleSolveRun.problem(assemble(raw), SampleSolveRun.dailyHoursLimits(null));
    return OfficialTimetable.build(problem, OfficialTimetable.read(raw), Fixtures.rooms());
  }

  private static Map<String, Lesson> byId(OfficialTimetable.Result result) {
    return result.timetable().getLessons().stream()
        .collect(Collectors.toMap(Lesson::getId, Function.identity()));
  }

  @Test
  void read_keys_the_placements_by_perfokarta_and_row_index() throws Exception {
    Map<String, OfficialTimetable.Official> read = OfficialTimetable.read(cases());

    assertThat(read).hasSize(8).doesNotContainKey("pk1/r8");
    assertThat(read.get("pk1/r0"))
        .isEqualTo(new OfficialTimetable.Official(DayOfWeek.TUESDAY, 3, 2, "НУК320"));
    assertThat(read.get("pk1/r5").day()).isEqualTo(DayOfWeek.SUNDAY);
  }

  @Test
  void a_lab_gets_its_official_day_start_hour_and_room() throws Exception {
    Lesson lab = byId(build(cases())).get("pk1/r0");

    assertThat(lab.getTimeslot()).isEqualTo(new Timeslot(DayOfWeek.TUESDAY, 3));
    assertThat(lab.getRoom()).isNotNull();
    assertThat(lab.getRoom().id()).isEqualTo("320 НУК");
  }

  @Test
  void a_union_stream_takes_the_placement_of_its_first_row() throws Exception {
    Map<String, Lesson> lessons = byId(build(cases()));

    Lesson union = lessons.get("pk1/r1");
    assertThat(union.getGroups()).hasSize(2);
    assertThat(union.getTimeslot()).isEqualTo(new Timeslot(DayOfWeek.WEDNESDAY, 5));
    assertThat(union.getRoom().id()).isEqualTo("320 НУК");
    assertThat(lessons).doesNotContainKey("pk1/r2");
  }

  @Test
  void unknown_or_empty_room_text_keeps_the_time_and_counts_as_no_room() throws Exception {
    OfficialTimetable.Result result = build(cases());
    Map<String, Lesson> lessons = byId(result);

    assertThat(lessons.get("pk1/r3").getTimeslot()).isEqualTo(new Timeslot(DayOfWeek.MONDAY, 7));
    assertThat(lessons.get("pk1/r3").getRoom()).isNull();
    assertThat(lessons.get("pk1/r4").getTimeslot()).isEqualTo(new Timeslot(DayOfWeek.MONDAY, 9));
    assertThat(lessons.get("pk1/r4").getRoom()).isNull();
    assertThat(result.counts().noRoom()).isEqualTo(2);
  }

  @Test
  void a_day_off_the_grid_or_a_start_after_hour_13_leaves_the_class_unplaced() throws Exception {
    OfficialTimetable.Result result = build(cases());
    Map<String, Lesson> lessons = byId(result);

    assertThat(lessons.get("pk1/r5").getTimeslot()).isNull();
    assertThat(lessons.get("pk1/r5").getRoom()).isNull();
    assertThat(lessons.get("pk1/r6").getTimeslot()).isNull();
    assertThat(result.counts().badSlot()).isEqualTo(2);
  }

  @Test
  void another_official_length_is_counted_and_the_class_keeps_its_own() throws Exception {
    OfficialTimetable.Result result = build(cases());
    Lesson lesson = byId(result).get("pk1/r7");

    assertThat(result.counts().lengthDiffers()).isEqualTo(1);
    assertThat(lesson.getHours()).isEqualTo(2);
    assertThat(lesson.getEndHour()).isEqualTo(3);
    assertThat(lesson.getTimeslot()).isEqualTo(new Timeslot(DayOfWeek.THURSDAY, 1));
  }

  @Test
  void sport_and_rows_without_official_stay_unplaced_as_no_official() throws Exception {
    OfficialTimetable.Result result = build(cases());
    Map<String, Lesson> lessons = byId(result);

    assertThat(lessons.get("sport/0").getTimeslot()).isNull();
    assertThat(lessons.get("pk1/r8").getTimeslot()).isNull();
    assertThat(result.counts()).isEqualTo(new OfficialTimetable.Counts(3, 2, 2, 2, 1));
    assertThat(result.counts().total()).isEqualTo(lessons.size());
  }

  @Test
  void an_export_without_official_gives_an_empty_map() throws Exception {
    JsonNode sample = Fixtures.mapper().readTree(Fixtures.SAMPLE.toFile());

    assertThat(OfficialTimetable.read(sample)).isEmpty();
  }

  @Test
  void two_official_classes_in_one_room_and_slot_are_one_room_conflict() throws Exception {
    JsonNode raw =
        export(
            List.of(
                teacher("t1", "pk1", List.of(row("1а", 0, official("MONDAY", 3, 2, "НУК320")))),
                teacher("t2", "pk2", List.of(row("1б", 0, official("MONDAY", 3, 2, "НУК320"))))),
            false);

    ScoreAnalysis<HardSoftScore> analysis = OfficialScoreRun.analyze(build(raw).timetable());

    assertThat(
            analysis.constraintAnalyses().stream()
                .filter(c -> c.constraintRef().constraintName().equals(Rule.ROOM_CONFLICT.id()))
                .findFirst()
                .orElseThrow()
                .matchCount())
        .isEqualTo(1);
  }

  // ---------------------------------------------------------------- the runner

  private static String run(JsonNode raw, long seconds, OfficialScoreRun.Solve solve)
      throws Exception {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    try (PrintStream out = new PrintStream(bytes, true, StandardCharsets.UTF_8)) {
      OfficialScoreRun.run(raw, seconds, solve, out);
    }
    return bytes.toString(StandardCharsets.UTF_8);
  }

  private static final OfficialScoreRun.Solve NO_SOLVER =
      (problem, seconds) -> {
        throw new AssertionError("no solver at 0 seconds");
      };

  @Test
  void the_runner_says_no_official_data_for_the_sample_and_returns() throws Exception {
    JsonNode sample = Fixtures.mapper().readTree(Fixtures.SAMPLE.toFile());

    assertThat(run(sample, 0, NO_SOLVER)).isEqualTo("no official data" + System.lineSeparator());
  }

  @Test
  void at_zero_seconds_the_runner_only_scores_the_official_timetable() throws Exception {
    String out = run(cases(), 0, NO_SOLVER);

    assertThat(out)
        .contains("OFFICIAL ")
        .contains("placed 3, time without room (noRoom) 2, unplaced: noOfficial 2, badSlot 2")
        .doesNotContain("GENERATED")
        .contains("room-conflict")
        .contains("teacher gap hours")
        .contains("group gap hours");
    assertThat(out.lines().filter(l -> l.startsWith("teacher-gaps"))).hasSize(1);
  }

  @Test
  void with_seconds_the_runner_lists_official_generated_and_difference_per_rule() throws Exception {
    JsonNode raw = cases();
    List<Long> asked = new ArrayList<>();
    OfficialScoreRun.Solve same =
        (problem, seconds) -> {
          asked.add(seconds);
          return OfficialTimetable.build(problem, OfficialTimetable.read(raw), Fixtures.rooms())
              .timetable();
        };

    String out = run(raw, 5, same);

    assertThat(asked).containsExactly(5L);
    assertThat(out).contains("GENERATED ").contains("generated").contains("diff");
    // the same placements on both sides: every rule and both gap lines differ by +0
    assertThat(out.lines().filter(l -> l.startsWith("room-type")).findFirst().orElseThrow())
        .contains("+0");
    assertThat(out.lines().filter(l -> l.startsWith("teacher gap hours")).findFirst().orElseThrow())
        .endsWith("+0");
    assertThat(out.lines().filter(l -> l.startsWith("group gap hours")).findFirst().orElseThrow())
        .endsWith("+0");
  }

  @Test
  void gap_hours_count_idle_hours_per_teacher_and_subgroup_day() throws Exception {
    JsonNode raw =
        export(
            List.of(
                teacher(
                    "t1",
                    "pk1",
                    List.of(
                        row("1а", 0, official("MONDAY", 1, 2, "НУК320")),
                        row("1а", 0, official("MONDAY", 7, 2, "НУК320"))))),
            false);

    OfficialScoreRun.Gaps gaps = OfficialScoreRun.gaps(build(raw).timetable());

    // hours 3-6 are free for the teacher and for subgroup 1а
    assertThat(gaps).isEqualTo(new OfficialScoreRun.Gaps(4, 4));
  }

  // ---------------------------------------------------------------- the days of the subgroups

  private static Timetable week(Lesson... lessons) {
    return new Timetable(
        TimeGrid.timeslots(),
        List.of(LessonMother.HALL),
        List.of(A, B),
        List.of(LessonMother.T1),
        List.of(lessons),
        ConstraintWeights.defaults().overrides());
  }

  @Test
  void single_class_days_are_counted_per_subgroup_and_week() throws Exception {
    JsonNode raw =
        export(
            List.of(
                teacher(
                    "t1",
                    "pk1",
                    List.of(
                        row("1а", 0, official("MONDAY", 1, 2, "НУК320")),
                        row("1а", 0, official("MONDAY", 3, 2, "НУК320")),
                        row("1а", 0, official("TUESDAY", 5, 2, "НУК320")),
                        row("1б", 0, official("MONDAY", 5, 2, "НУК320"))))),
            false);

    StudentDays days = StudentDays.of(build(raw).timetable(), false);

    // weeks 3 and 4: 1а has a full Monday and a single Tuesday, 1б a single Monday
    assertThat(days).isEqualTo(new StudentDays(6, 4, 0));
    assertThat(run(raw, 0, NO_SOLVER))
        .contains("single-class days, without sport: official 4 of 6 (66.7 %)")
        .contains("short nights, without sport: official 0");
  }

  @Test
  void single_class_days_look_at_odd_and_even_weeks_and_the_own_term() {
    Lesson odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(DayOfWeek.MONDAY, 1).build();
    Lesson every = lesson().at(DayOfWeek.MONDAY, 3).build();
    Lesson ended = lesson().groups(A, B).shorterTerms(Map.of(A, 2)).at(DayOfWeek.FRIDAY, 3).build();

    assertThat(StudentDays.of(week(odd, every), false)).isEqualTo(new StudentDays(2, 1, 0));
    // only 1б still has the joined class in weeks 3 and 4
    assertThat(StudentDays.of(week(ended), false)).isEqualTo(new StudentDays(2, 2, 0));
  }

  @Test
  void a_short_night_is_a_late_evening_before_a_start_at_7_15() {
    Lesson late = lesson().at(DayOfWeek.MONDAY, 11).build(); // hours 11 and 12, until 19:00
    Lesson early = lesson().at(DayOfWeek.TUESDAY, 1).build();
    Lesson hourElevenOnly = lesson().hours(1).at(DayOfWeek.MONDAY, 11).build();
    Lesson later = lesson().at(DayOfWeek.TUESDAY, 3).build();
    Lesson oddEarly =
        lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(DayOfWeek.TUESDAY, 1).build();
    Lesson otherGroup = lesson().groups(B).at(DayOfWeek.TUESDAY, 1).build();

    assertThat(StudentDays.of(week(late, early), false).shortNights()).isEqualTo(2);
    assertThat(StudentDays.of(week(late, oddEarly), false).shortNights()).isEqualTo(1);
    assertThat(StudentDays.of(week(hourElevenOnly, early), false).shortNights()).isZero();
    assertThat(StudentDays.of(week(late, later), false).shortNights()).isZero();
    assertThat(StudentDays.of(week(late, otherGroup), false).shortNights()).isZero();
  }

  @Test
  void an_evening_on_friday_is_no_short_night() {
    Lesson friday = lesson().at(DayOfWeek.FRIDAY, 11).build();
    Lesson monday = lesson().at(DayOfWeek.MONDAY, 1).build();

    assertThat(StudentDays.of(week(friday, monday), false).shortNights()).isZero();
  }

  @Test
  void sport_counts_only_when_it_is_asked_for() {
    Lesson lab = lesson().type(LessonType.LAB).at(DayOfWeek.MONDAY, 1).build();
    Lesson sport = lesson().type(LessonType.SPORT).at(DayOfWeek.MONDAY, 11).build();
    Lesson early = lesson().at(DayOfWeek.TUESDAY, 1).build();
    Timetable timetable = week(lab, sport, early);

    assertThat(StudentDays.of(timetable, false)).isEqualTo(new StudentDays(4, 4, 0));
    assertThat(StudentDays.of(timetable, true)).isEqualTo(new StudentDays(4, 2, 2));
  }

  @Test
  void a_timetable_without_classes_has_no_days_and_a_share_of_zero() throws Exception {
    String out = run(cases(), 5, (problem, seconds) -> problem);

    assertThat(out.lines().filter(l -> l.startsWith("single-class days")))
        .hasSize(2)
        .allMatch(l -> l.endsWith("generated 0 of 0 (0.0 %)"));
    assertThat(out.lines().filter(l -> l.startsWith("short nights")))
        .hasSize(2)
        .allMatch(l -> l.endsWith("generated 0"));
  }

  // ---------------------------------------------------------------- the changes of building

  private static BuildingChanges changes(Lesson... lessons) {
    return BuildingChanges.of(week(lessons));
  }

  private static BuildingChanges pairs(int groupChanges, int groups, int changes, int teachers) {
    return new BuildingChanges(
        new BuildingChanges.Pairs(groupChanges, groups),
        new BuildingChanges.Pairs(changes, teachers));
  }

  @Test
  void changes_of_building_are_counted_per_subgroup_and_teacher() throws Exception {
    JsonNode raw =
        export(
            List.of(
                teacher(
                    "t1",
                    "pk1",
                    List.of(
                        row("1а", 0, official("MONDAY", 1, 2, "НУК320")),
                        row("1а", 0, official("MONDAY", 3, 2, "ТВ201")), // a change
                        row("1а", 0, official("MONDAY", 5, 2, "ТВ201")), // the same building
                        row("1а", 0, official("MONDAY", 7, 2, "НУК320")), // after lunch
                        row("1а", 0, official("MONDAY", 11, 2, "ТВ201"))))), // a free period
            false);

    assertThat(BuildingChanges.of(build(raw).timetable())).isEqualTo(pairs(1, 2, 1, 2));
    assertThat(run(raw, 0, NO_SOLVER))
        .contains("building changes, groups: official 1 of 2 (50.0 %)")
        .contains("building changes, teachers: official 1 of 2 (50.0 %)");
  }

  @Test
  void changes_of_building_look_at_odd_and_even_weeks_and_the_own_term() {
    WeekSet odd = WeekSet.fullTerm().oddWeeks();
    Lesson every = lesson().groups(A, B).at(DayOfWeek.MONDAY, 1).build();
    Lesson oddFirst = lesson().groups(A, B).weeks(odd).at(DayOfWeek.MONDAY, 1).build();
    Lesson oddNext =
        lesson().groups(A, B).weeks(odd).at(DayOfWeek.MONDAY, 3).in(LessonMother.LAB).build();
    Lesson evenNext =
        lesson()
            .groups(A, B)
            .weeks(WeekSet.fullTerm().evenWeeks())
            .at(DayOfWeek.MONDAY, 3)
            .in(LessonMother.LAB)
            .build();
    Lesson joined =
        lesson().groups(A, B).shorterTerms(Map.of(A, 10)).at(DayOfWeek.MONDAY, 1).build();
    Lesson late =
        lesson()
            .groups(A, B)
            .weeks(WeekSet.range(11, 15))
            .at(DayOfWeek.MONDAY, 3)
            .in(LessonMother.LAB)
            .build();

    assertThat(changes(every, oddNext)).isEqualTo(pairs(2, 2, 1, 1));
    assertThat(changes(oddFirst, evenNext)).isEqualTo(pairs(0, 0, 0, 0));
    // the term of 1а ends before the second class begins
    assertThat(changes(joined, late)).isEqualTo(pairs(1, 1, 1, 1));
  }

  @Test
  void a_room_without_a_building_makes_no_pair() {
    Lesson hall = lesson().at(DayOfWeek.MONDAY, 1).build();
    Lesson gym = lesson().at(DayOfWeek.MONDAY, 3).in(LessonMother.GYM).build();
    Lesson noRoom = lesson().at(DayOfWeek.MONDAY, 3).build();
    noRoom.setRoom(null);

    assertThat(changes(hall, gym, noRoom)).isEqualTo(pairs(0, 0, 0, 0));
  }

  @Test
  void a_timetable_without_pairs_has_a_share_of_zero() throws Exception {
    String out = run(cases(), 5, (problem, seconds) -> problem);

    assertThat(out.lines().filter(l -> l.startsWith("building changes")))
        .hasSize(2)
        .allMatch(l -> l.endsWith("generated 0 of 0 (0.0 %)"));
  }

  // ---------------------------------------------------------------- the days of the teachers

  @Test
  void teacher_days_above_eight_hours_are_counted_per_teacher_and_day() throws Exception {
    JsonNode raw =
        export(
            List.of(
                teacher(
                    "t1",
                    "pk1",
                    List.of(
                        row("1а", 0, official("MONDAY", 1, 2, "НУК320")),
                        row("1а", 0, official("MONDAY", 3, 2, "НУК320")),
                        row("1а", 0, official("MONDAY", 5, 2, "НУК320")),
                        row("1а", 0, official("MONDAY", 7, 2, "НУК320")),
                        row("1б", 0, official("MONDAY", 7, 2, "ТВ201")), // at the same time
                        row("1а", 0, official("MONDAY", 9, 2, "НУК320")),
                        row("1а", 0, official("TUESDAY", 1, 2, "НУК320")))),
                teacher("t2", "pk2", List.of(row("1б", 0, official("MONDAY", 1, 2, "ТВ201"))))),
            false);

    assertThat(TeacherDays.of(build(raw).timetable())).isEqualTo(new TeacherDays(1, 3, 2, 10));
    assertThat(run(raw, 0, NO_SOLVER))
        .contains(
            "teacher days above 8 hours: official 1 of 3, hours too many 2, longest day 10"
                + System.lineSeparator());
  }

  @Test
  void teacher_days_look_at_odd_and_even_weeks_and_leave_out_part_time_dates() {
    WeekSet odd = WeekSet.fullTerm().oddWeeks();
    WeekSet even = WeekSet.fullTerm().evenWeeks();
    Lesson morning = lesson().hours(3).at(DayOfWeek.MONDAY, 1).build();
    Lesson noon = lesson().hours(3).at(DayOfWeek.MONDAY, 4).build();
    Lesson oddLate = lesson().hours(3).weeks(odd).at(DayOfWeek.MONDAY, 7).build();
    Lesson evenLate = lesson().hours(3).weeks(even).at(DayOfWeek.MONDAY, 10).build();
    evenLate.setRoom(null);
    LocalDate date = LocalDate.of(2026, 9, 1);
    Lesson dated = lesson().hours(9).on(date, 1).build();

    assertThat(TeacherDays.of(week(morning, noon, oddLate, evenLate, dated)))
        .isEqualTo(new TeacherDays(1, 1, 1, 9));
  }

  @Test
  void a_timetable_without_classes_has_no_teacher_days() throws Exception {
    String out = run(cases(), 5, (problem, seconds) -> problem);

    assertThat(out).contains(", generated 0 of 0, hours too many 0, longest day 0");
  }
}
