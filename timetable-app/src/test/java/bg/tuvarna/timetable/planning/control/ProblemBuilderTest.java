package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.FixedRooms.closed;
import static bg.tuvarna.timetable.planning.control.FixedRooms.with;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.SEMINAR;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ProblemBuilderTest {

  private static final List<Room> ROOMS = List.of(HALL, HALL_2, LAB, SEMINAR);

  @Test
  void builds_an_unsolved_timetable_on_the_grid() {
    LessonSpec a = lesson().teacher(T1).requires(RoomType.LECTURE_HALL).spec();
    LessonSpec b = lesson().teacher(T2).requires(RoomType.COMPUTER_LAB).spec();
    Timetable problem =
        ProblemBuilder.build(
            List.of(a, b), List.of(T1), ROOMS, ConstraintWeights.defaults().overrides());
    assertThat(problem.getTimeslots()).hasSize(40);
    assertThat(problem.getLessons().getFirst().getCandidateTimeslots()).hasSize(30);
    assertThat(problem.getExerciseGroups()).isEmpty();
    assertThat(problem.getRooms()).isEqualTo(ROOMS);
    assertThat(problem.getLessons()).hasSize(2).noneMatch(l -> l.isAssigned());
    assertThat(problem.getTeachers()).containsExactly(T1, T2);
    assertThat(problem.getStudentGroups()).containsExactly(LessonMother.A);
    assertThat(problem.getScore()).isNull();
    assertThat(problem.getConstraintWeightOverrides()).isNotNull();
  }

  @Test
  void a_teacher_without_classes_stays_in_the_problem() {
    LessonSpec a = lesson().teacher(T1).spec();
    Timetable problem =
        ProblemBuilder.build(
            List.of(a), List.of(T1, T2), ROOMS, ConstraintWeights.defaults().overrides());
    assertThat(problem.getTeachers()).containsExactly(T1, T2);
  }

  @Test
  void candidate_rooms_meet_every_need() {
    LessonSpec lab = lesson().requires(RoomType.COMPUTER_LAB).spec();
    assertThat(ProblemBuilder.candidateRooms(lab, ROOMS)).containsExactly(LAB);
    LessonSpec lecture = lesson().requires(RoomType.LECTURE_HALL).pc(true).spec();
    assertThat(ProblemBuilder.candidateRooms(lecture, ROOMS)).containsExactly(HALL);
    LessonSpec named = lesson().allowedRooms("212 Е", "608 Е").spec();
    assertThat(ProblemBuilder.candidateRooms(named, ROOMS)).containsExactly(HALL, HALL_2);
  }

  @Test
  void falls_back_to_named_or_typed_rooms_then_to_every_room() {
    LessonSpec tooBig = lesson().requires(RoomType.COMPUTER_LAB).students(90).spec();
    assertThat(ProblemBuilder.candidateRooms(tooBig, ROOMS)).containsExactly(LAB);
    LessonSpec namedTooBig = lesson().allowedRooms("408 ТВ").students(90).spec();
    assertThat(ProblemBuilder.candidateRooms(namedTooBig, ROOMS)).containsExactly(LAB);
    LessonSpec noSuchType = lesson().requires(RoomType.SPORTS_HALL).spec();
    assertThat(ProblemBuilder.candidateRooms(noSuchType, ROOMS)).isEqualTo(ROOMS);
  }

  @Test
  void part_time_classes_know_when_the_full_time_term_starts() {
    LessonSpec partTime = lesson().teacher(T1).hours(3).groups(LessonMother.OTHER).spec();
    LocalDate termStart = LocalDate.of(2026, 9, 14);
    PartTimePeriod period =
        new PartTimePeriod(LocalDate.of(2026, 8, 31), LocalDate.of(2026, 9, 19), Set.of())
            .withTermStart(termStart);
    Timetable problem =
        ProblemBuilder.build(
            List.of(),
            List.of(partTime),
            period,
            List.of(),
            List.of(T1),
            ROOMS,
            ConstraintWeights.defaults().overrides());
    assertThat(problem.getLessons())
        .singleElement()
        .satisfies(lesson -> assertThat(lesson.getTermStart()).isEqualTo(termStart));
  }

  @Test
  void dated_absences_reach_the_classes_and_the_teachers_they_belong_to() {
    LocalDate date = LocalDate.of(2026, 9, 9);
    DatedAbsence absence =
        new DatedAbsence(T1.id(), date, LocalTime.of(9, 0), LocalTime.of(17, 0), "ДИ");
    Timetable problem =
        ProblemBuilder.build(
            List.of(lesson().teacher(T1).spec()),
            List.of(lesson().teacher(T1).hours(3).spec(), lesson().teacher(T2).hours(3).spec()),
            new PartTimePeriod(date, date.plusDays(3), Set.of()),
            List.of(absence),
            List.of(T1),
            ROOMS,
            ConstraintWeights.defaults().overrides());
    assertThat(problem.getLessons())
        .extracting(lesson -> lesson.getTeacher().absences())
        .containsExactly(List.of(absence), List.of(absence), List.of());
    assertThat(problem.getTeachers())
        .extracting(teacher -> teacher.absences())
        .containsExactly(List.of(absence), List.of());
  }

  @Test
  void part_time_classes_get_the_dates_and_blocks_of_the_period() {
    LessonSpec weekly = lesson().teacher(T1).requires(RoomType.LECTURE_HALL).spec();
    LessonSpec partTime =
        lesson()
            .teacher(T1)
            .hours(3)
            .groups(LessonMother.OTHER)
            .requires(RoomType.LECTURE_HALL)
            .spec();
    PartTimePeriod period =
        new PartTimePeriod(
            LocalDate.of(2026, 8, 31), LocalDate.of(2026, 9, 19), Set.of(LocalDate.of(2026, 9, 7)));
    Timetable problem =
        ProblemBuilder.build(
            List.of(weekly),
            List.of(partTime),
            period,
            List.of(),
            List.of(T1),
            ROOMS,
            ConstraintWeights.defaults().overrides());
    assertThat(problem.getPartTimePeriods()).containsExactly(period);
    assertThat(problem.getLessons()).hasSize(2);
    assertThat(problem.getLessons().get(0).getCandidateTimeslots()).noneMatch(Timeslot::isDated);
    List<Timeslot> dated = problem.getLessons().get(1).getCandidateTimeslots();
    assertThat(dated)
        .hasSize(17 * 2)
        .allMatch(Timeslot::isDated)
        .allMatch(slot -> period.contains(slot.date()) && !period.isHoliday(slot.date()))
        .extracting(Timeslot::startHour)
        .containsOnly(2, 8);
    assertThat(problem.getTimeslots()).hasSize(40 + 34);
  }

  @Test
  void a_closed_room_is_left_out_of_every_step_of_the_candidates() {
    LessonSpec fitting = lesson().requires(RoomType.LECTURE_HALL).spec();
    assertThat(ProblemBuilder.candidateRooms(fitting, with(ROOMS, closed(HALL))))
        .containsExactly(HALL_2);
    LessonSpec named = lesson().allowedRooms("408 ТВ", "105 ТВ").students(90).spec();
    assertThat(ProblemBuilder.candidateRooms(named, with(ROOMS, closed(LAB))))
        .containsExactly(SEMINAR);
    LessonSpec typed = lesson().requires(RoomType.LECTURE_HALL).students(500).spec();
    assertThat(ProblemBuilder.candidateRooms(typed, with(ROOMS, closed(HALL_2))))
        .containsExactly(HALL);
    LessonSpec noSuchType = lesson().requires(RoomType.SPORTS_HALL).spec();
    assertThat(ProblemBuilder.candidateRooms(noSuchType, with(ROOMS, closed(LAB))))
        .containsExactly(HALL, HALL_2, SEMINAR);
  }

  @Test
  void a_class_whose_only_named_room_is_closed_gets_the_open_rooms_and_breaks_the_room_rule() {
    LessonSpec spec = lesson().allowedRooms("408 ТВ").spec();
    List<Room> rooms = with(ROOMS, closed(LAB));
    List<Room> candidates = ProblemBuilder.candidateRooms(spec, rooms);
    assertThat(candidates).containsExactly(HALL, HALL_2, SEMINAR);

    Timetable problem =
        ProblemBuilder.build(
            List.of(spec), List.of(), rooms, ConstraintWeights.defaults().overrides());
    assertThat(problem.getRooms()).as("the full list, for reading").isEqualTo(rooms);
    Lesson placed = problem.getLessons().getFirst();
    placed.setTimeslot(placed.getCandidateTimeslots().getFirst());
    placed.setRoom(candidates.getFirst());
    try (SolverManager<Timetable, UUID> manager =
        SolverManager.create(SolverConfig.createFromXmlResource("solverConfig.xml"))) {
      SolutionManager<Timetable, HardSoftScore> scores = SolutionManager.create(manager);
      assertThat(ViolationExplainer.explain(scores.analyze(problem)))
          .extracting(ViolationSummary::rule)
          .contains(Rule.ROOM_REQUEST);
    }
  }
}
