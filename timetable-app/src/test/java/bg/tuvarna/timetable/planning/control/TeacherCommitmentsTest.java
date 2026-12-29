package bg.tuvarna.timetable.planning.control;

import static java.time.DayOfWeek.FRIDAY;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.WeeklyCommitment;
import bg.tuvarna.timetable.planning.control.TeacherCommitments.Decided;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;

class TeacherCommitmentsTest {

  private static final String OTHER = "Друга заетост (комисии)";
  private static final String COUNCIL = "Катедрен съвет";

  private final Set<LiftedCommitment> lifted = new HashSet<>();
  private Optional<ImportResult> newest = Optional.empty();
  private final TeacherCommitments commitments =
      new TeacherCommitments(
          new DatasetService(null, null, null, null, null, null) {
            @Override
            public Optional<ImportResult> newest() {
              return newest;
            }
          },
          new LiftedCommitmentStore(null, null) {
            @Override
            public Set<LiftedCommitment> all() {
              return Set.copyOf(lifted);
            }

            @Override
            public void save(LiftedCommitment commitment, boolean on) {
              if (on) {
                lifted.add(commitment);
              } else {
                lifted.remove(commitment);
              }
            }
          });

  @Test
  void teachers_are_sorted_by_name_and_their_commitments_by_day_and_hours() {
    WeeklyCommitment friday = commitment("Петров", FRIDAY, 8, 9, OTHER);
    WeeklyCommitment late = commitment("Петров", MONDAY, 10, 12, OTHER);
    WeeklyCommitment longer = commitment("Петров", MONDAY, 9, 12, OTHER);
    WeeklyCommitment early = commitment("Петров", MONDAY, 9, 11, OTHER);
    WeeklyCommitment council = commitment("Иванов", MONDAY, 9, 11, COUNCIL);
    imported(friday, late, longer, early, council);

    assertThat(commitments.all().keySet()).containsExactly("Иванов", "Петров");
    assertThat(commitments.all().get("Петров"))
        .extracting(Decided::commitment)
        .containsExactly(early, longer, late, friday);
  }

  @Test
  void a_council_at_the_hours_of_a_lifted_entry_is_not_shown_as_lifted() {
    WeeklyCommitment council = commitment("Петров", MONDAY, 9, 11, COUNCIL);
    WeeklyCommitment other = commitment("Петров", MONDAY, 9, 11, OTHER);
    imported(council, other);

    assertThat(commitments.decide(key("Петров", 9, 11), true)).isEqualTo(new Decided(other, true));
    assertThat(commitments.all().get("Петров"))
        .containsExactlyInAnyOrder(new Decided(council, false), new Decided(other, true));

    assertThat(commitments.decide(key("Петров", 9, 11), false))
        .isEqualTo(new Decided(other, false));
    assertThat(lifted).isEmpty();
  }

  @Test
  void what_is_not_there_or_always_blocks_is_refused() {
    imported(commitment("Петров", MONDAY, 9, 11, COUNCIL));

    assertThatThrownBy(() -> commitments.decide(key("Петров", 9, 11), true))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("винаги блокира");
    for (LiftedCommitment unknown : List.of(key("Петров", 9, 12), key("Иванов", 9, 11))) {
      assertThatThrownBy(() -> commitments.decide(unknown, true))
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining("няма такава");
    }
    assertThat(lifted).isEmpty();
  }

  @Test
  void without_a_dataset_there_is_nothing_to_show_or_lift() {
    assertThat(commitments.all()).isEmpty();
    assertThatThrownBy(() -> commitments.decide(key("Петров", 9, 11), true))
        .isInstanceOf(IllegalArgumentException.class);
  }

  private void imported(WeeklyCommitment... list) {
    newest =
        Optional.of(
            new ImportResult(
                List.of(),
                List.of(),
                List.of(),
                new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
                List.of(),
                List.of(),
                List.of(),
                List.of(),
                List.of(list)));
  }

  private static WeeklyCommitment commitment(
      String teacher, DayOfWeek day, int from, int to, String kind) {
    return new WeeklyCommitment(
        teacher, day, LocalTime.of(from, 0), LocalTime.of(to, 0), kind, List.of("бележка"));
  }

  private static LiftedCommitment key(String teacher, int from, int to) {
    return new LiftedCommitment(teacher, MONDAY, LocalTime.of(from, 0), LocalTime.of(to, 0));
  }
}
