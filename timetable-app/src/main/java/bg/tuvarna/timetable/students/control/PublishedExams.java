package bg.tuvarna.timetable.students.control;

import bg.tuvarna.timetable.exams.control.ExamPlacements;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The exams of every published exam schedule, built once per run and version and kept in memory
 * (ticket #970), so a lookup by faculty number does not get slower with every session (F8, F10).
 *
 * <p>A lookup reads all published runs, so unlike {@code SheetCache} there is no limit on their
 * number: {@link #keepOnly} forgets the runs that are no longer published. Two requests for the
 * same missing entry build it once; the second waits for the first. A failed build is not kept.
 */
@ApplicationScoped
public class PublishedExams {

  /** The Micrometer name; Prometheus shows it as {@code timetable_published_exams_built_total}. */
  static final String BUILT = "timetable.published.exams.built";

  /**
   * What a lookup needs of one schedule. All requests share the exams, so nobody may change them.
   *
   * @param session the session the exams belong to
   * @param exams every exam in time order, unplaced ones last
   */
  record Kept(ExamSession session, List<Exam> exams) {
    Kept {
      exams = List.copyOf(exams);
    }

    static Kept of(ExamSchedule schedule) {
      return new Kept(schedule.getSession(), ExamPlacements.byTime(schedule));
    }
  }

  private record Entry(int version, CompletableFuture<Optional<Kept>> value) {}

  private final Function<UUID, Optional<ExamSchedule>> builder;
  private final Counter buildCounter;
  private final Map<UUID, Entry> entries = new HashMap<>();

  @Inject
  public PublishedExams(ExamScheduleService schedules, MeterRegistry registry) {
    this(schedules::placements, registry);
  }

  PublishedExams(Function<UUID, Optional<ExamSchedule>> builder, MeterRegistry registry) {
    this.builder = builder;
    this.buildCounter =
        Counter.builder(BUILT)
            .description("Published exam schedules built for the lookup, not read from memory")
            .register(registry);
  }

  /** Forgets every run that is not among these. */
  void keepOnly(Collection<ExamRun> published) {
    var ids = published.stream().map(ExamRun::id).collect(Collectors.toSet());
    synchronized (entries) {
      entries.keySet().retainAll(ids);
    }
  }

  /**
   * The exams of a published run, from memory when they were built for its version.
   *
   * @param run the run as just read, so its version is current
   * @return empty when the run has no session document
   */
  Optional<Kept> exams(ExamRun run) {
    Entry entry;
    boolean mine = false;
    synchronized (entries) {
      entry = entries.get(run.id());
      if (entry == null || entry.version() != run.version()) {
        entry = new Entry(run.version(), new CompletableFuture<>());
        entries.put(run.id(), entry);
        mine = true;
      }
    }
    if (mine) {
      build(run.id(), entry);
    }
    try {
      return entry.value().join();
    } catch (CompletionException e) {
      if (e.getCause() instanceof RuntimeException cause) {
        throw cause;
      }
      throw e;
    }
  }

  /** Ends the wait of every reader of the entry, also when the build fails. */
  private void build(UUID id, Entry entry) {
    try {
      Optional<Kept> built = builder.apply(id).map(Kept::of);
      buildCounter.increment();
      entry.value().complete(built);
    } catch (RuntimeException | Error e) {
      synchronized (entries) {
        entries.remove(id, entry);
      }
      entry.value().completeExceptionally(e);
    }
  }

  /** How many runs are kept now. */
  int entries() {
    synchronized (entries) {
      return entries.size();
    }
  }
}
