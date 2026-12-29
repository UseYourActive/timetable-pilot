package bg.tuvarna.timetable.planning.control.moves;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.score.director.ScoreDirector;
import bg.tuvarna.timetable.planning.control.moves.PlaceMove.Place;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.lang.reflect.Proxy;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

/** The move that frees a part-time block (#852): what it proposes, and what it never proposes. */
class FreeBlockMoveFactoryTest {

  /** The Monday the term starts on. */
  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 14);

  private static final Timeslot BEFORE_TERM = Timeslot.on(TERM_START.minusDays(3), 2);
  private static final Timeslot IN_TERM = Timeslot.on(TERM_START, 2);
  private static final Timeslot MONDAY_1 = new Timeslot(DayOfWeek.MONDAY, 1);
  private static final Timeslot MONDAY_3 = new Timeslot(DayOfWeek.MONDAY, 3);
  private static final Timeslot FRIDAY_9 = new Timeslot(DayOfWeek.FRIDAY, 9);

  private final Lesson session = session(T1, BEFORE_TERM);
  private final Lesson sameTime = pinned(session(T1, BEFORE_TERM));

  @Test
  void a_weekly_class_leaves_the_block_and_the_clashing_session_takes_it() {
    Lesson weekly = weekly(T1, MONDAY_3, List.of(MONDAY_1, MONDAY_3, FRIDAY_9));

    // Monday 1 overlaps the block too, so only Friday is left for the weekly class.
    assertThat(moves(session, sameTime, weekly))
        .isNotEmpty()
        .containsOnly(
            new PlaceMove(
                List.of(new Place(session, IN_TERM, HALL), new Place(weekly, FRIDAY_9, HALL))));
  }

  @Test
  void a_free_block_is_taken_without_moving_a_weekly_class() {
    Lesson evenWeeks =
        new Lesson(
            lesson().teacher(T1).groups(B).weeks(WeekSet.fullTerm().evenWeeks()).spec(),
            List.of(HALL),
            MONDAY_3,
            HALL);

    assertThat(moves(session, sameTime, evenWeeks))
        .containsOnly(new PlaceMove(List.of(new Place(session, IN_TERM, HALL))));
  }

  @Test
  void a_session_that_meets_nobody_stays() {
    assertThat(moves(session, weekly(T1, MONDAY_3, List.of(MONDAY_3, FRIDAY_9)))).isEmpty();
  }

  @Test
  void a_pinned_weekly_class_keeps_its_block() {
    Lesson weekly = pinned(weekly(T1, MONDAY_3, List.of(MONDAY_3, FRIDAY_9)));

    assertThat(moves(session, sameTime, weekly)).isEmpty();
  }

  @Test
  void a_pinned_session_is_never_moved() {
    ScoreDirector<Timetable> director = director(pinned(session), sameTime);
    FreeBlockMoveFactory factory = new FreeBlockMoveFactory();

    assertThat(factory.createRandomMoveIterator(director, new Random(0)).hasNext()).isFalse();
    assertThat(factory.getSize(director)).isZero();
  }

  @Test
  void a_block_with_another_session_is_not_taken() {
    assertThat(moves(session, sameTime, pinned(session(T1, IN_TERM)))).isEmpty();
  }

  @Test
  void a_weekly_class_without_another_free_time_keeps_its_block() {
    Lesson weekly = weekly(T1, MONDAY_3, List.of(MONDAY_3, FRIDAY_9));
    Lesson friday = pinned(weekly(T1, FRIDAY_9, List.of(FRIDAY_9)));

    assertThat(moves(session, sameTime, weekly, friday)).isEmpty();
  }

  @Test
  void a_block_in_which_the_teacher_is_absent_is_not_taken() {
    Teacher absent =
        T1.withAbsences(
            List.of(new DatedAbsence(T1.id(), TERM_START, LocalTime.MIN, LocalTime.MAX, "ДИ")));

    assertThat(moves(session(absent, BEFORE_TERM), pinned(session(absent, BEFORE_TERM)))).isEmpty();
  }

  @Test
  void a_weekly_class_gets_a_free_room_at_its_new_time() {
    Lesson weekly =
        new Lesson(
            lesson().teacher(T1).groups(B).spec(),
            List.of(HALL, HALL_2),
            List.of(MONDAY_3, FRIDAY_9));
    place(weekly, MONDAY_3, HALL);
    Lesson inHall =
        pinned(
            new Lesson(lesson().teacher(T2).groups(OTHER).spec(), List.of(HALL), FRIDAY_9, HALL));

    assertThat(moves(session, sameTime, weekly, inHall))
        .containsOnly(
            new PlaceMove(
                List.of(new Place(session, IN_TERM, HALL), new Place(weekly, FRIDAY_9, HALL_2))));
  }

  @Test
  void a_block_without_a_free_room_is_not_taken() {
    Lesson inHall =
        pinned(
            new Lesson(lesson().teacher(T2).groups(OTHER).spec(), List.of(HALL), MONDAY_3, HALL));

    assertThat(moves(session, sameTime, inHall)).isEmpty();
  }

  @Test
  void without_part_time_classes_there_is_no_move() {
    ScoreDirector<Timetable> director = director(weekly(T1, MONDAY_3, List.of(MONDAY_3, FRIDAY_9)));

    assertThat(
            new FreeBlockMoveFactory().createRandomMoveIterator(director, new Random(0)).hasNext())
        .isFalse();
  }

  @Test
  void the_classes_of_a_new_working_solution_are_used() {
    FreeBlockMoveFactory factory = new FreeBlockMoveFactory();
    ScoreDirector<Timetable> first = director(sameTime);
    factory.phaseStarted(first);
    assertThat(factory.getSize(first)).isZero();

    ScoreDirector<Timetable> second = director(session);

    assertThat(factory.getSize(second)).isEqualTo(2);
    factory.phaseEnded(second);
  }

  @Test
  void only_a_random_order_is_supported() {
    ScoreDirector<Timetable> director = director(session);

    assertThatThrownBy(() -> new FreeBlockMoveFactory().createOriginalMoveIterator(director))
        .isInstanceOf(UnsupportedOperationException.class);
  }

  /** A part-time class with one block before the term and one on its first Monday. */
  private static Lesson session(Teacher teacher, Timeslot timeslot) {
    Lesson session =
        new Lesson(
            lesson().teacher(teacher).groups(A).hours(3).spec(),
            List.of(HALL),
            List.of(BEFORE_TERM, IN_TERM));
    session.setTermStart(TERM_START);
    return place(session, timeslot, HALL);
  }

  private static Lesson weekly(Teacher teacher, Timeslot timeslot, List<Timeslot> candidates) {
    Lesson weekly =
        new Lesson(lesson().teacher(teacher).groups(B).spec(), List.of(HALL), candidates);
    return place(weekly, timeslot, HALL);
  }

  private static Lesson place(Lesson lesson, Timeslot timeslot, Room room) {
    lesson.setTimeslot(timeslot);
    lesson.setRoom(room);
    return lesson;
  }

  private static Lesson pinned(Lesson lesson) {
    lesson.setPinned(true);
    return lesson;
  }

  /** The moves among 500 that change something. */
  private static List<PlaceMove> moves(Lesson... lessons) {
    Iterator<PlaceMove> iterator =
        new FreeBlockMoveFactory().createRandomMoveIterator(director(lessons), new Random(0));
    List<PlaceMove> moves = new ArrayList<>();
    for (int i = 0; i < 500 && iterator.hasNext(); i++) {
      PlaceMove move = iterator.next();
      if (!move.places().isEmpty()) {
        moves.add(move);
      }
    }
    return moves;
  }

  /** A score director that only knows its timetable. */
  @SuppressWarnings("unchecked")
  private static ScoreDirector<Timetable> director(Lesson... lessons) {
    Timetable timetable =
        new Timetable(
            List.of(),
            List.of(HALL, HALL_2),
            List.of(),
            List.of(),
            List.of(lessons),
            ConstraintWeightOverrides.none());
    return (ScoreDirector<Timetable>)
        Proxy.newProxyInstance(
            FreeBlockMoveFactoryTest.class.getClassLoader(),
            new Class<?>[] {ScoreDirector.class},
            (proxy, method, arguments) -> {
              if (method.getName().equals("getWorkingSolution")) {
                return timetable;
              }
              throw new UnsupportedOperationException(method.getName());
            });
  }
}
