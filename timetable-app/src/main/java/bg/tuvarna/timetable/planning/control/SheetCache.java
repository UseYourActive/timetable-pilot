package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.export.control.RoomSheets;
import bg.tuvarna.timetable.export.control.SheetBuilder;
import bg.tuvarna.timetable.export.entity.CancelledDates;
import bg.tuvarna.timetable.export.entity.EarlierPlaces;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.planning.entity.CancellationsChanged;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.RoomsChanged;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.settings.entity.SettingsChanged;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.enterprise.event.TransactionPhase;
import jakarta.inject.Inject;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;

/**
 * The unfiltered sheets of the timetables that are not solving, built once per run and version and
 * kept in memory (ticket #423), so search and reading only filter them (F10, F11, Q008).
 *
 * <p>An entry is built again when the version, the status or the publication state of the run
 * differs from the one it was built for, after the first teaching day or the part-time period was
 * saved, after a room was corrected, after a class of its dataset was recorded as not held on a
 * date or the record was withdrawn, and after it was dropped. A run that is solving is never kept:
 * it is built from its live best solution on every request. The least recently used entry goes when
 * more than {@code timetable.sheets.cache-size} runs are kept. Two requests for the same missing
 * entry build it once; the second waits for the first.
 */
@ApplicationScoped
public class SheetCache {

  /** The Micrometer name; Prometheus shows it as {@code timetable_sheets_built_total}. */
  static final String BUILT = "timetable.sheets.built";

  /**
   * The sheets of one run.
   *
   * @param sheets every sheet, with the course projects and specialty data of the dataset
   * @param plain every sheet without them, as the filter values have always been read
   * @param teachers the teachers of the timetable by id, for the department and faculty filters
   * @param rooms one sheet per room of the timetable, sorted by room id (ticket #185)
   */
  public record Sheets(
      List<Sheet> sheets, List<Sheet> plain, Map<String, Teacher> teachers, List<Sheet> rooms) {
    public Sheets {
      sheets = List.copyOf(sheets);
      plain = List.copyOf(plain);
      teachers = Collections.unmodifiableMap(new TreeMap<>(teachers));
      rooms = List.copyOf(rooms);
    }
  }

  /** What an entry was built for; a run that differs in any of them is built again. */
  private record Stamp(int version, RunStatus status, @Nullable Publication publication) {
    static Stamp of(TimetableRun run) {
      return new Stamp(
          run.version(),
          run.status(),
          run.publication() == null ? null : run.publication().state());
    }
  }

  private record Entry(
      UUID datasetId, Stamp stamp, long generation, CompletableFuture<Optional<Sheets>> value) {}

  private final Function<UUID, Optional<Sheets>> builder;
  private final int size;
  private final Counter buildCounter;
  private final AtomicLong generation = new AtomicLong();
  private final Map<UUID, Entry> entries;

  @Inject
  public SheetCache(
      TimetableService timetables,
      LessonCancellationService cancellations,
      MeterRegistry registry,
      @ConfigProperty(name = "timetable.sheets.cache-size", defaultValue = "8") int size) {
    this(id -> build(timetables, cancellations, id), registry, size);
  }

  SheetCache(Function<UUID, Optional<Sheets>> builder, MeterRegistry registry, int size) {
    if (size < 1) {
      throw new IllegalArgumentException("timetable.sheets.cache-size must be at least 1: " + size);
    }
    this.builder = builder;
    this.size = size;
    this.buildCounter =
        Counter.builder(BUILT)
            .description("Sheets of a timetable built from its assignments, not read from memory")
            .register(registry);
    this.entries =
        new LinkedHashMap<>(16, 0.75f, true) {
          @Override
          protected boolean removeEldestEntry(Map.Entry<UUID, Entry> eldest) {
            return size() > SheetCache.this.size;
          }
        };
  }

  /**
   * The sheets of a run, from memory when they were built for its current version.
   *
   * @param run the run as just read, so its version and state are current
   * @return empty when the run's dataset no longer exists
   */
  public Optional<Sheets> sheets(TimetableRun run) {
    if (run.status() == RunStatus.SOLVING) {
      return build(run.id());
    }
    Stamp stamp = Stamp.of(run);
    long current = generation.get();
    Entry entry;
    boolean mine = false;
    synchronized (entries) {
      entry = entries.get(run.id());
      if (entry == null || !entry.stamp().equals(stamp) || entry.generation() != current) {
        entry = new Entry(run.datasetId(), stamp, current, new CompletableFuture<>());
        entries.put(run.id(), entry);
        mine = true;
      }
    }
    if (mine) {
      try {
        entry.value().complete(build(run.id()));
      } catch (RuntimeException e) {
        drop(run.id(), entry);
        entry.value().completeExceptionally(e);
        throw e;
      }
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

  private Optional<Sheets> build(UUID id) {
    Optional<Sheets> sheets = builder.apply(id);
    buildCounter.increment();
    return sheets;
  }

  /** Forgets the sheets of one run. */
  public void drop(UUID id) {
    synchronized (entries) {
      entries.remove(id);
    }
  }

  private void drop(UUID id, Entry entry) {
    synchronized (entries) {
      entries.remove(id, entry);
    }
  }

  /** Forgets every run: what they show came from settings or rooms that changed. */
  public void dropAll() {
    generation.incrementAndGet();
    synchronized (entries) {
      entries.clear();
    }
  }

  /** The saved settings change the dates of every sheet; heard after their commit. */
  void onSettingsChanged(@Observes(during = TransactionPhase.AFTER_SUCCESS) SettingsChanged event) {
    dropAll();
  }

  /** A corrected room changes the type and seats on its sheet; heard after the commit. */
  void onRoomsChanged(@Observes(during = TransactionPhase.AFTER_SUCCESS) RoomsChanged event) {
    dropAll();
  }

  /** Classes of a dataset got or lost a date on which they are not held; heard after the commit. */
  void onCancellationsChanged(
      @Observes(during = TransactionPhase.AFTER_SUCCESS) CancellationsChanged event) {
    synchronized (entries) {
      entries.values().removeIf(entry -> entry.datasetId().equals(event.datasetId()));
    }
  }

  /** How many runs are kept now. */
  int entries() {
    synchronized (entries) {
      return entries.size();
    }
  }

  static Optional<Sheets> build(
      TimetableService timetables, LessonCancellationService cancellations, UUID id) {
    Optional<TimetableRun> run = timetables.find(id);
    Optional<Timetable> timetable = timetables.assignments(id);
    if (run.isEmpty() || timetable.isEmpty()) {
      return Optional.empty();
    }
    Optional<ImportResult> dataset = timetables.dataset(id);
    CancelledDates cancelled = cancellations.dates(run.get().datasetId(), timetable.get());
    EarlierPlaces earlier = earlier(run.get(), timetable.get(), timetables::assignments);
    return Optional.of(of(timetable.get(), dataset.orElse(null), cancelled, earlier));
  }

  /**
   * Where the classes of a published run were in the one it replaced (#894). Drafts and cancelled
   * runs have none, and the comparison needs no score.
   */
  static EarlierPlaces earlier(
      TimetableRun run, Timetable timetable, Function<UUID, Optional<Timetable>> assignments) {
    UUID replaced = run.replacedTimetableId();
    if (replaced == null || !run.isPublic()) {
      return EarlierPlaces.none();
    }
    return assignments
        .apply(replaced)
        .map(older -> EarlierPlaces.of(TimetableChanges.compare(older, timetable, replaced)))
        .orElseGet(EarlierPlaces::none);
  }

  /** Every sheet of a timetable and its teachers, with every class held on all its dates. */
  public static Sheets of(Timetable timetable, @Nullable ImportResult dataset) {
    return of(timetable, dataset, CancelledDates.none(), EarlierPlaces.none());
  }

  /**
   * Every sheet of a timetable and its teachers, with the dates on which classes are not held and
   * the earlier places of moved classes.
   */
  static Sheets of(
      Timetable timetable,
      @Nullable ImportResult dataset,
      CancelledDates cancelled,
      EarlierPlaces earlier) {
    List<Sheet> sheets =
        dataset == null
            ? SheetBuilder.build(timetable, List.of(), List.of())
            : SheetBuilder.build(timetable, dataset.courseProjects(), dataset.specialties());
    return new Sheets(
        earlier.mark(cancelled.mark(sheets)),
        SheetBuilder.build(timetable, List.of()),
        teachers(timetable),
        earlier.mark(
            cancelled.mark(
                RoomSheets.build(timetable, dataset == null ? List.of() : dataset.specialties()))));
  }

  /** The teachers of the timetable by id, for the department and faculty filters. */
  static Map<String, Teacher> teachers(Timetable timetable) {
    Map<String, Teacher> teachers = new TreeMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      teachers.putIfAbsent(lesson.getTeacher().id(), lesson.getTeacher());
    }
    return teachers;
  }
}
