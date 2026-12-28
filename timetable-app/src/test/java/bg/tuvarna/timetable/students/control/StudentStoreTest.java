package bg.tuvarna.timetable.students.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.students.entity.Student;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

/** The list of faculty numbers, with the repository kept in memory. */
class StudentStoreTest {

  private final MemoryRepository repository = new MemoryRepository();
  private final StudentStore store =
      new StudentStore(
          repository,
          new SaveLock(null) {
            @Override
            public void take(Saved saved) {
              repository.calls.add("lock " + saved);
            }
          });

  @Test
  void replacing_the_list_takes_the_lock_and_deletes_the_old_rows_first() {
    store.replace(List.of(new Student("61362001", A)));
    store.replace(List.of(new Student("61362002", B)));

    assertThat(repository.calls)
        .containsExactly(
            "lock STUDENTS",
            "delete",
            "flush",
            "persist",
            "lock STUDENTS",
            "delete",
            "flush",
            "persist");
    assertThat(store.group("61362001")).isEmpty();
    assertThat(store.group("61362002")).contains(B);
  }

  private static final class MemoryRepository extends StudentRepository {
    final Map<String, StudentRow> rows = new LinkedHashMap<>();
    final List<String> calls = new ArrayList<>();

    @Override
    public long deleteAll() {
      calls.add("delete");
      long count = rows.size();
      rows.clear();
      return count;
    }

    @Override
    public void flush() {
      calls.add("flush");
    }

    @Override
    public void persist(StudentRow row) {
      calls.add("persist");
      rows.put(row.facultyNumber, row);
    }

    @Override
    public Optional<StudentRow> findByIdOptional(String id) {
      return Optional.ofNullable(rows.get(id));
    }
  }
}
