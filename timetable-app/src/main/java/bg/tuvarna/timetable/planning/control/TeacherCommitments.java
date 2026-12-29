package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.WeeklyCommitment;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

/** The weekly commitments of the newest dataset and what staff decided about them (F6, R11). */
@ApplicationScoped
public class TeacherCommitments {

  private static final Comparator<WeeklyCommitment> ORDER =
      Comparator.comparing(WeeklyCommitment::day)
          .thenComparing(WeeklyCommitment::from)
          .thenComparing(WeeklyCommitment::to)
          .thenComparing(WeeklyCommitment::kind);

  private final DatasetService datasets;
  private final LiftedCommitmentStore store;

  public TeacherCommitments(DatasetService datasets, LiftedCommitmentStore store) {
    this.datasets = datasets;
    this.store = store;
  }

  /** A commitment, and whether staff decided that it is none. */
  public record Decided(WeeklyCommitment commitment, boolean lifted) {}

  /** The teachers with weekly commitments by name, each with theirs by day and hours. */
  public Map<String, List<Decided>> all() {
    Set<LiftedCommitment> lifted = store.all();
    return newest().stream()
        .sorted(ORDER)
        .collect(
            Collectors.groupingBy(
                WeeklyCommitment::teacher,
                TreeMap::new,
                Collectors.mapping(
                    c -> new Decided(c, c.liftable() && lifted.contains(key(c))),
                    Collectors.toList())));
  }

  /**
   * Stores or takes back the decision „Не е заетост“ for one commitment.
   *
   * @return the commitment after the change
   * @throws IllegalArgumentException when the newest dataset has no such commitment, or it always
   *     blocks
   */
  public Decided decide(LiftedCommitment wanted, boolean lifted) {
    List<WeeklyCommitment> found =
        newest().stream().filter(c -> key(c).equals(wanted)).sorted(ORDER).toList();
    if (found.isEmpty()) {
      throw new IllegalArgumentException(
          "Последният импорт няма такава седмична заетост на този преподавател.");
    }
    WeeklyCommitment commitment =
        found.stream()
            .filter(WeeklyCommitment::liftable)
            .findFirst()
            .orElseThrow(() ->
                new IllegalArgumentException(
                    "Заетостта е от вид, който винаги блокира; „Не е заетост“ се отбелязва само"
                        + " за „Друга заетост“."));
    store.save(wanted, lifted);
    return new Decided(commitment, lifted);
  }

  private List<WeeklyCommitment> newest() {
    return datasets.newest().map(ImportResult::commitments).orElse(List.of());
  }

  private static LiftedCommitment key(WeeklyCommitment c) {
    return new LiftedCommitment(c.teacher(), c.day(), c.from(), c.to());
  }
}
