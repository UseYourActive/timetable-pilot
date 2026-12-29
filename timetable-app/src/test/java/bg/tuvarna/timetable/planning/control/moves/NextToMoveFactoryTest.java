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
import bg.tuvarna.timetable.planning.control.LessonMother;
import bg.tuvarna.timetable.planning.control.moves.PlaceMove.Place;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.lang.reflect.Proxy;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The moves that close gaps (#597): what they propose, and what they never propose. */
class NextToMoveFactoryTest {

  private static final Timeslot MONDAY_1 = new Timeslot(DayOfWeek.MONDAY, 1);
  private static final Timeslot MONDAY_3 = new Timeslot(DayOfWeek.MONDAY, 3);
  private static final Timeslot MONDAY_5 = new Timeslot(DayOfWeek.MONDAY, 5);
  private static final Timeslot FRIDAY_9 = new Timeslot(DayOfWeek.FRIDAY, 9);

  private final List<String> changes = new ArrayList<>();

  @Test
  void a_class_goes_directly_before_or_after_a_class_of_its_group() {
    Lesson far = placed(lesson().teacher(T1).groups(A), FRIDAY_9, HALL);
    Lesson other = pinned(placed(lesson().teacher(T2).groups(A), MONDAY_3, HALL));

    assertThat(places(far, other))
        .containsExactlyInAnyOrder(
            new Place(far, MONDAY_1, HALL), new Place(far, MONDAY_5, HALL));
  }

  @Test
  void a_class_goes_next_to_a_class_of_its_teacher() {
    Lesson far = placed(lesson().teacher(T1).groups(A), FRIDAY_9, HALL);
    Lesson other = pinned(placed(lesson().teacher(T1).groups(OTHER), MONDAY_3, HALL));

    assertThat(places(far, other)).extracting(Place::timeslot).contains(MONDAY_1, MONDAY_5);
  }

  @Test
  void two_classes_change_their_times() {
    Lesson first = placed(lesson().teacher(T1).groups(A), MONDAY_1, HALL);
    Lesson second = placed(lesson().teacher(T2).groups(A), FRIDAY_9, HALL_2);

    assertThat(moves(first, second))
        .extracting(PlaceMove::places)
        .contains(List.of(new Place(first, FRIDAY_9, HALL), new Place(second, MONDAY_1, HALL_2)));
  }

  @Test
  void a_pinned_class_is_never_in_a_move() {
    Lesson free = placed(lesson().groups(A), FRIDAY_9, HALL);
    Lesson fixed = pinned(placed(lesson().groups(A), MONDAY_3, HALL));

    assertThat(places(free, fixed)).isNotEmpty().extracting(Place::lesson).containsOnly(free);
  }

  @Test
  void nothing_is_proposed_when_every_class_is_pinned() {
    ScoreDirector<Timetable> director =
        director(
            pinned(placed(lesson().groups(A), FRIDAY_9, HALL)),
            pinned(placed(lesson().groups(A), MONDAY_3, HALL)));
    NextToMoveFactory factory = new NextToMoveFactory();

    assertThat(factory.createRandomMoveIterator(director, new Random(0)).hasNext()).isFalse();
    assertThat(factory.getSize(director)).isZero();
  }

  @Test
  void a_time_that_the_class_cannot_use_is_never_proposed() {
    Lesson limited =
        new Lesson(
            lesson().teacher(T1).groups(A).spec(), List.of(HALL), List.of(FRIDAY_9, MONDAY_5));
    limited.setTimeslot(FRIDAY_9);
    limited.setRoom(HALL);
    Lesson other = placed(lesson().teacher(T2).groups(A), MONDAY_3, HALL_2);

    // Exchanging the two would put the first one on Monday at 09:15, which it cannot use.
    assertThat(places(limited, other))
        .filteredOn(place -> place.lesson() == limited)
        .extracting(Place::timeslot)
        .containsOnly(MONDAY_5);
  }

  @Test
  void a_time_at_which_the_teacher_or_group_is_busy_is_not_proposed() {
    Lesson far = placed(lesson().teacher(T1).groups(A, B), FRIDAY_9, HALL);
    Lesson other = pinned(placed(lesson().teacher(T2).groups(A), MONDAY_3, HALL_2));
    Lesson before = pinned(placed(lesson().teacher(T2).groups(B), MONDAY_1, HALL_2));
    Lesson after = pinned(placed(lesson().teacher(T1).groups(OTHER), MONDAY_5, HALL_2));

    assertThat(places(far, other, before, after))
        .extracting(Place::timeslot)
        .containsOnly(new Timeslot(DayOfWeek.MONDAY, 7));
  }

  @Test
  void a_class_gets_a_free_room_when_its_own_is_taken() {
    Lesson far = placed(lesson().teacher(T1).groups(A), FRIDAY_9, HALL);
    Lesson other = pinned(placed(lesson().teacher(T2).groups(A), MONDAY_3, HALL));
    Lesson inHall = pinned(placed(lesson().teacher(T2).groups(OTHER), MONDAY_5, HALL));

    assertThat(places(far, other, inHall))
        .containsExactlyInAnyOrder(
            new Place(far, MONDAY_1, HALL), new Place(far, MONDAY_5, HALL_2));
  }

  @Test
  void a_time_without_a_free_room_is_not_proposed() {
    Lesson far = placed(lesson().teacher(T1).groups(A), FRIDAY_9, HALL);
    Lesson other = pinned(placed(lesson().teacher(T2).groups(A), MONDAY_3, HALL));
    Lesson inHall = pinned(placed(lesson().teacher(T2).groups(OTHER), MONDAY_5, HALL));
    Lesson inHall2 = pinned(placed(lesson().teacher(T2).groups(OTHER), MONDAY_5, HALL_2));

    assertThat(places(far, other, inHall, inHall2)).containsOnly(new Place(far, MONDAY_1, HALL));
  }

  @Test
  void beside_a_class_of_three_hours_the_next_period_start_is_used() {
    Lesson far = placed(lesson().teacher(T1).groups(A), FRIDAY_9, HALL);
    Lesson other = pinned(placed(lesson().teacher(T2).groups(A).hours(3), MONDAY_1, HALL));

    assertThat(places(far, other)).containsOnly(new Place(far, MONDAY_5, HALL));
  }

  @Test
  void a_part_time_class_stays_on_its_dates() {
    LocalDate date = LocalDate.of(2026, 9, 1);
    Timeslot morning = Timeslot.on(date, 2);
    Timeslot afternoon = Timeslot.on(date.plusDays(1), 8);
    Lesson dated =
        new Lesson(
            lesson().teacher(T1).groups(A).hours(3).spec(),
            List.of(HALL),
            List.of(morning, afternoon));
    dated.setTimeslot(morning);
    dated.setRoom(HALL);
    Lesson weekly = placed(lesson().teacher(T1).groups(OTHER), MONDAY_3, HALL);

    assertThat(moves(dated, weekly))
        .flatExtracting(PlaceMove::places)
        .extracting(Place::lesson)
        .doesNotContain(dated);
  }

  @Test
  void a_class_without_a_place_is_no_neighbour_but_gets_one() {
    Lesson unplaced = new Lesson(lesson().teacher(T1).groups(A).spec(), List.of(HALL));
    Lesson other = placed(lesson().teacher(T2).groups(A), MONDAY_3, HALL);

    assertThat(places(unplaced, other))
        .containsExactlyInAnyOrder(
            new Place(unplaced, MONDAY_1, HALL), new Place(unplaced, MONDAY_5, HALL));
  }

  @Test
  void the_classes_of_a_new_working_solution_are_used() {
    NextToMoveFactory factory = new NextToMoveFactory();
    ScoreDirector<Timetable> first = director(placed(lesson().groups(A), MONDAY_1, HALL));
    factory.phaseStarted(first);
    assertThat(factory.getSize(first)).isZero();

    ScoreDirector<Timetable> second =
        director(
            placed(lesson().groups(A), MONDAY_1, HALL), placed(lesson().groups(A), FRIDAY_9, HALL));

    assertThat(factory.getSize(second)).isEqualTo(8);
    factory.phaseEnded(second);
  }

  @Test
  void only_a_random_order_is_supported() {
    ScoreDirector<Timetable> director = director(placed(lesson().groups(A), MONDAY_1, HALL));

    assertThatThrownBy(() -> new NextToMoveFactory().createOriginalMoveIterator(director))
        .isInstanceOf(UnsupportedOperationException.class);
  }

  @Test
  void a_move_changes_time_and_room_and_tells_the_solver() {
    Lesson moved = placed(lesson().groups(A), MONDAY_1, HALL);
    PlaceMove move = new PlaceMove(List.of(new Place(moved, FRIDAY_9, HALL_2)));

    assertThat(move.isMoveDoable(director(moved))).isTrue();
    move.doMoveOnly(director(moved));

    assertThat(moved.getTimeslot()).isEqualTo(FRIDAY_9);
    assertThat(moved.getRoom()).isEqualTo(HALL_2);
    assertThat(changes)
        .containsExactly(
            "beforeVariableChanged timeslot",
            "afterVariableChanged timeslot",
            "beforeVariableChanged room",
            "afterVariableChanged room");
    assertThat(move.isMoveDoable(director(moved))).isFalse();
  }

  @Test
  void moves_with_the_same_places_are_equal() {
    Lesson moved = placed(lesson().groups(A), MONDAY_1, HALL);
    PlaceMove move = new PlaceMove(List.of(new Place(moved, FRIDAY_9, HALL_2)));

    assertThat(move)
        .isEqualTo(new PlaceMove(List.of(new Place(moved, FRIDAY_9, HALL_2))))
        .hasSameHashCodeAs(new PlaceMove(List.of(new Place(moved, FRIDAY_9, HALL_2))))
        .isNotEqualTo(new PlaceMove(List.of(new Place(moved, FRIDAY_9, HALL))));
    assertThat(move.rebase(director(moved))).isEqualTo(move);
    assertThat(move.getPlanningEntities()).isEqualTo(List.of(moved));
    assertThat(move.getPlanningValues()).isEqualTo(List.of(FRIDAY_9, HALL_2));
    assertThat(move).hasToString(move.places().toString());
  }

  private static Lesson placed(LessonMother mother, Timeslot timeslot, Room room) {
    return new Lesson(mother.spec(), List.of(HALL, HALL_2), timeslot, room);
  }

  private static Lesson pinned(Lesson lesson) {
    lesson.setPinned(true);
    return lesson;
  }

  /** Every different place proposed in 500 moves. */
  private Set<Place> places(Lesson... lessons) {
    Set<Place> places = new HashSet<>();
    moves(lessons).forEach(move -> places.addAll(move.places()));
    return places;
  }

  private List<PlaceMove> moves(Lesson... lessons) {
    Iterator<PlaceMove> iterator =
        new NextToMoveFactory().createRandomMoveIterator(director(lessons), new Random(0));
    List<PlaceMove> moves = new ArrayList<>();
    for (int i = 0; i < 500 && iterator.hasNext(); i++) {
      moves.add(iterator.next());
    }
    return moves;
  }

  /** A score director that only knows its timetable and notes the changes it is told about. */
  @SuppressWarnings("unchecked")
  private ScoreDirector<Timetable> director(Lesson... lessons) {
    Timetable timetable =
        new Timetable(
            List.of(),
            List.of(HALL, HALL_2),
            List.of(),
            List.of(),
            List.of(lessons),
            ConstraintWeightOverrides.of(Map.of()));
    return (ScoreDirector<Timetable>)
        Proxy.newProxyInstance(
            getClass().getClassLoader(),
            new Class<?>[] {ScoreDirector.class},
            (proxy, method, arguments) ->
                switch (method.getName()) {
                  case "getWorkingSolution" -> timetable;
                  case "lookUpWorkingObject" -> arguments[0];
                  case "beforeVariableChanged", "afterVariableChanged" -> {
                    changes.add(method.getName() + " " + arguments[1]);
                    yield null;
                  }
                  default -> throw new UnsupportedOperationException(method.getName());
                });
  }
}
