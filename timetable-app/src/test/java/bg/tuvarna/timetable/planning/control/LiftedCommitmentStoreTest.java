package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.TUESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import bg.tuvarna.timetable.planning.entity.Teacher;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

class LiftedCommitmentStoreTest {

  private static final LocalTime NINE = LocalTime.of(9, 0);
  private static final LocalTime NOON = LocalTime.of(12, 0);
  private static final LiftedCommitment MORNING =
      new LiftedCommitment("Петров", MONDAY, NINE, NOON);
  private static final BlockedTime OTHER_WORK =
      new BlockedTime(MONDAY, NINE, NOON, "ДРУГА ЗАЕТОСТ (КОМИСИИ)");

  /** Keeps the rows in a list, so the store runs without a database. */
  private static final class ListRepository extends LiftedCommitmentRepository {
    final List<LiftedCommitmentRow> rows = new ArrayList<>();
    final List<String> calls = new ArrayList<>();

    @Override
    public List<LiftedCommitmentRow> listAll() {
      return List.copyOf(rows);
    }

    @Override
    public @Nullable LiftedCommitmentRow findById(LiftedCommitmentRow.Key key) {
      calls.add("find");
      return rows.stream().filter(row -> key(row).equals(key)).findFirst().orElse(null);
    }

    @Override
    public boolean deleteById(LiftedCommitmentRow.Key key) {
      calls.add("delete");
      return rows.removeIf(row -> key(row).equals(key));
    }

    @Override
    public void persist(LiftedCommitmentRow row) {
      calls.add("persist");
      rows.add(row);
    }

    private static LiftedCommitmentRow.Key key(LiftedCommitmentRow row) {
      return new LiftedCommitmentRow.Key(row.teacherName, row.day, row.startTime, row.endTime);
    }
  }

  private final ListRepository repository = new ListRepository();
  private final LiftedCommitmentStore store =
      new LiftedCommitmentStore(
          repository,
          new SaveLock(null) {
            @Override
            public void take(Saved saved) {
              repository.calls.add("lock " + saved);
            }
          });

  @Test
  void a_decision_is_stored_once_under_the_lock_and_read_back() {
    store.save(new LiftedCommitment(" Петров ", MONDAY, NINE, NOON), true);
    store.save(MORNING, true);

    assertThat(store.all()).containsExactly(MORNING);
    assertThat(repository.rows).hasSize(1);
    assertThat(repository.calls)
        .containsExactly("lock COMMITMENTS", "find", "persist", "lock COMMITMENTS", "find");
  }

  @Test
  void a_decision_taken_back_is_gone_and_the_others_stay() {
    LiftedCommitment tuesday = new LiftedCommitment("Петров", TUESDAY, NINE, NOON);
    store.save(MORNING, true);
    store.save(tuesday, true);
    repository.calls.clear();

    store.save(MORNING, false);
    store.save(MORNING, false);

    assertThat(store.all()).containsExactly(tuesday);
    assertThat(repository.calls)
        .containsExactly("lock COMMITMENTS", "delete", "lock COMMITMENTS", "delete");
  }

  @Test
  void only_the_lifted_entry_of_this_teacher_stops_blocking() {
    BlockedTime council = new BlockedTime(MONDAY, NINE, NOON, "КАТЕДРЕН СЪВЕТ");
    BlockedTime longer = new BlockedTime(MONDAY, NINE, NOON.plusHours(1), OTHER_WORK.reason());
    BlockedTime later = new BlockedTime(MONDAY, NINE.plusHours(1), NOON, OTHER_WORK.reason());
    BlockedTime tuesday = new BlockedTime(TUESDAY, NINE, NOON, OTHER_WORK.reason());
    Teacher petrov = teacher("Петров", OTHER_WORK, council, longer, later, tuesday);
    Teacher ivanov = teacher("Иванов", OTHER_WORK);

    List<Teacher> applied = LiftedCommitmentStore.apply(List.of(petrov, ivanov), Set.of(MORNING));

    assertThat(applied.getFirst().blocked()).containsExactly(council, longer, later, tuesday);
    assertThat(applied.getLast()).isSameAs(ivanov);
  }

  @Test
  void the_classes_get_their_teachers_without_the_lifted_entry() {
    LessonSpec petrov = lesson().teacher(teacher("Петров", OTHER_WORK)).spec();
    LessonSpec ivanov = lesson().teacher(teacher("Иванов", OTHER_WORK)).spec();
    List<LessonSpec> specs = List.of(petrov, ivanov);

    List<LessonSpec> applied = LiftedCommitmentStore.applyToSpecs(specs, Set.of(MORNING));

    assertThat(applied.getFirst().teacher().blocked()).isEmpty();
    assertThat(applied.getFirst().id()).isEqualTo(petrov.id());
    assertThat(applied.getLast()).isSameAs(ivanov);
    assertThat(LiftedCommitmentStore.applyToSpecs(specs, Set.of())).isSameAs(specs);
  }

  @Test
  void keys_are_equal_by_name_day_and_hours() {
    LiftedCommitmentRow.Key key = key("Петров", MONDAY, "09:00", "12:00");

    assertThat(key)
        .isEqualTo(key("Петров", MONDAY, "09:00", "12:00"))
        .hasSameHashCodeAs(key("Петров", MONDAY, "09:00", "12:00"))
        .isNotEqualTo(key("Иванов", MONDAY, "09:00", "12:00"))
        .isNotEqualTo(key("Петров", TUESDAY, "09:00", "12:00"))
        .isNotEqualTo(key("Петров", MONDAY, "10:00", "12:00"))
        .isNotEqualTo(key("Петров", MONDAY, "09:00", "13:00"))
        .isNotEqualTo("Петров");
    assertThat(key.hashCode())
        .isNotEqualTo(Objects.hashCode(key("Петров", MONDAY, "09:00", "13:00")));
  }

  private static LiftedCommitmentRow.Key key(String name, DayOfWeek day, String from, String to) {
    return new LiftedCommitmentRow.Key(name, day.name(), from, to);
  }

  private static Teacher teacher(String name, BlockedTime... blocked) {
    return new Teacher(name, name, "СИТ", List.of(blocked));
  }
}
