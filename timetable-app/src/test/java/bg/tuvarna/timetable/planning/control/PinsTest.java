package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.DayOfWeek;
import java.util.List;
import org.junit.jupiter.api.Test;

class PinsTest {

  private final LessonSpec placed = lesson().spec();
  private final LessonSpec unplaced = lesson().spec();
  private final Timetable timetable =
      ProblemBuilder.build(
          List.of(placed, unplaced),
          List.of(),
          List.of(HALL),
          ConstraintWeights.defaults().overrides());

  PinsTest() {
    Lesson first = timetable.getLessons().getFirst();
    first.setTimeslot(new Timeslot(DayOfWeek.MONDAY, 1));
    first.setRoom(HALL);
  }

  @Test
  void pins_and_unpins_a_placed_class() {
    Pins.apply(timetable, List.of(placed.id()), true);
    assertThat(timetable.getLessons().getFirst().isPinned()).isTrue();
    assertThat(timetable.getLessons().get(1).isPinned()).isFalse();

    Pins.apply(timetable, List.of(placed.id()), false);
    assertThat(timetable.getLessons().getFirst().isPinned()).isFalse();
  }

  @Test
  void an_unplaced_class_cannot_be_pinned_but_can_be_unpinned() {
    assertThatThrownBy(() -> Pins.apply(timetable, List.of(placed.id(), unplaced.id()), true))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(unplaced.id());
    assertThat(timetable.getLessons().getFirst().isPinned()).isFalse();

    Pins.apply(timetable, List.of(unplaced.id()), false);
    assertThat(timetable.getLessons().get(1).isPinned()).isFalse();
  }

  @Test
  void unknown_class_or_none_is_refused() {
    assertThatThrownBy(() -> Pins.apply(timetable, List.of("gone"), true))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("gone");
    assertThatThrownBy(() -> Pins.apply(timetable, List.of(), true))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
