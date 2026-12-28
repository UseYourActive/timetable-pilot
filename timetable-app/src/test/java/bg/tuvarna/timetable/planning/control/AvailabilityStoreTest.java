package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.planning.entity.Availability;
import bg.tuvarna.timetable.planning.entity.AvailabilitySlot;
import bg.tuvarna.timetable.planning.entity.Teacher;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AvailabilityStoreTest {

  /** Keeps the rows in a list, so the store runs without a database. */
  static final class ListRepository extends TeacherAvailabilityRepository {
    final List<TeacherAvailabilityRow> rows = new ArrayList<>();
    final List<String> calls = new ArrayList<>();

    @Override
    public List<TeacherAvailabilityRow> listAll() {
      return List.copyOf(rows);
    }

    @Override
    public long delete(String query, Object... params) {
      calls.add("delete " + params[0]);
      int before = rows.size();
      rows.removeIf(row -> row.teacherName.equals(params[0]));
      return (long) before - rows.size();
    }

    @Override
    public void flush() {
      calls.add("flush");
    }

    @Override
    public void persist(TeacherAvailabilityRow row) {
      calls.add("persist " + row.teacherName + " " + row.day + " " + row.hour);
      rows.add(row);
    }
  }

  private final ListRepository repository = new ListRepository();
  private final AvailabilityStore store =
      new AvailabilityStore(
          repository,
          new SaveLock(null) {
            @Override
            public void take(Saved saved) {
              repository.calls.add("lock " + saved);
            }
          });

  private static AvailabilitySlot slot(DayOfWeek day, int hour, Availability kind) {
    return new AvailabilitySlot(day, hour, kind);
  }

  @Test
  void all_groups_by_teacher_name_and_sorts_by_day_and_hour() {
    repository.rows.add(new TeacherAvailabilityRow("Петров", "TUESDAY", 2, "PREFERRED"));
    repository.rows.add(new TeacherAvailabilityRow("Иванов", "MONDAY", 3, "UNWANTED"));
    repository.rows.add(new TeacherAvailabilityRow("Петров", "MONDAY", 5, "UNAVAILABLE"));
    repository.rows.add(new TeacherAvailabilityRow("Петров", "MONDAY", 1, "UNAVAILABLE"));

    Map<String, List<AvailabilitySlot>> all = store.all();

    assertThat(all.keySet()).containsExactly("Иванов", "Петров");
    assertThat(all.get("Иванов")).containsExactly(slot(DayOfWeek.MONDAY, 3, Availability.UNWANTED));
    assertThat(all.get("Петров"))
        .containsExactly(
            slot(DayOfWeek.MONDAY, 1, Availability.UNAVAILABLE),
            slot(DayOfWeek.MONDAY, 5, Availability.UNAVAILABLE),
            slot(DayOfWeek.TUESDAY, 2, Availability.PREFERRED));
  }

  @Test
  void all_is_empty_without_entries() {
    assertThat(store.all()).isEmpty();
  }

  @Test
  void replace_removes_the_old_entries_of_the_trimmed_name_and_stores_the_new_sorted() {
    repository.rows.add(new TeacherAvailabilityRow("Петров", "FRIDAY", 7, "UNWANTED"));
    repository.rows.add(new TeacherAvailabilityRow("Иванов", "FRIDAY", 7, "UNWANTED"));

    List<AvailabilitySlot> stored =
        store.replace(
            "  Петров ",
            List.of(
                slot(DayOfWeek.WEDNESDAY, 4, Availability.PREFERRED),
                slot(DayOfWeek.MONDAY, 2, Availability.UNAVAILABLE)));

    assertThat(stored)
        .containsExactly(
            slot(DayOfWeek.MONDAY, 2, Availability.UNAVAILABLE),
            slot(DayOfWeek.WEDNESDAY, 4, Availability.PREFERRED));
    assertThat(repository.calls)
        .containsExactly(
            "lock AVAILABILITY",
            "delete Петров",
            "flush",
            "persist Петров WEDNESDAY 4",
            "persist Петров MONDAY 2");
    assertThat(store.all().get("Петров")).isEqualTo(stored);
    assertThat(store.all().get("Иванов"))
        .containsExactly(slot(DayOfWeek.FRIDAY, 7, Availability.UNWANTED));
  }

  @Test
  void replace_with_no_hours_removes_the_teacher() {
    repository.rows.add(new TeacherAvailabilityRow("Петров", "FRIDAY", 7, "UNWANTED"));

    assertThat(store.replace("Петров", List.of())).isEmpty();
    assertThat(store.all()).isEmpty();
  }

  @Test
  void replace_rejects_a_blank_name_and_an_hour_given_twice() {
    List<AvailabilitySlot> one = List.of(slot(DayOfWeek.MONDAY, 1, Availability.UNWANTED));
    assertThatThrownBy(() -> store.replace("   ", one))
        .isInstanceOf(IllegalArgumentException.class);

    List<AvailabilitySlot> twice =
        List.of(
            slot(DayOfWeek.MONDAY, 1, Availability.UNWANTED),
            slot(DayOfWeek.MONDAY, 2, Availability.UNWANTED),
            slot(DayOfWeek.MONDAY, 1, Availability.PREFERRED));
    assertThatThrownBy(() -> store.replace("Петров", twice))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("MONDAY, 1");
    assertThat(repository.calls).isEmpty();
  }

  @Test
  void apply_changes_only_the_teachers_with_entries() {
    Teacher petrov = new Teacher("t1", "Петров", "СИТ", List.of());
    Teacher ivanov = new Teacher("t2", "Иванов", "СИТ", List.of());
    List<AvailabilitySlot> slots = List.of(slot(DayOfWeek.MONDAY, 1, Availability.UNAVAILABLE));

    List<Teacher> applied =
        List.copyOf(AvailabilityStore.apply(List.of(petrov, ivanov), Map.of("Петров", slots)));

    assertThat(applied).containsExactly(petrov.withAvailability(slots), ivanov);
    assertThat(applied.get(0).blocked()).hasSize(1);
  }

  @Test
  void keys_are_equal_by_name_day_and_hour() {
    TeacherAvailabilityRow.Key key = key("Петров", "MONDAY", 1);

    assertThat(key)
        .isEqualTo(key("Петров", "MONDAY", 1))
        .hasSameHashCodeAs(key("Петров", "MONDAY", 1))
        .isNotEqualTo(key("Иванов", "MONDAY", 1))
        .isNotEqualTo(key("Петров", "TUESDAY", 1))
        .isNotEqualTo(key("Петров", "MONDAY", 2))
        .isNotEqualTo("Петров");
    assertThat(key.hashCode()).isNotEqualTo(key("Петров", "MONDAY", 2).hashCode());
  }

  private static TeacherAvailabilityRow.Key key(String name, String day, int hour) {
    TeacherAvailabilityRow.Key key = new TeacherAvailabilityRow.Key();
    key.teacherName = name;
    key.day = day;
    key.hour = hour;
    return key;
  }
}
