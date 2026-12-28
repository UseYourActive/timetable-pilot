package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.control.DailyHours;
import bg.tuvarna.timetable.planning.control.Feasibility;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import bg.tuvarna.timetable.planning.entity.Room;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.jboss.logging.Logger;
import org.jspecify.annotations.Nullable;

/** Imports perfokarta exports and turns stored ones into weekly classes. */
@ApplicationScoped
public class DatasetService {

  private static final Logger LOG = Logger.getLogger(DatasetService.class);

  private final DatasetStore store;
  private final RoomCatalog rooms;
  private final ImportConfig config;
  private final DailyHours dailyHours;
  private final ObjectMapper mapper;
  private final Clock clock;
  private final ImportMetrics metrics;
  private final Map<UUID, ImportResult> cache = new ConcurrentHashMap<>();

  @Inject
  public DatasetService(
      DatasetStore store,
      RoomCatalog rooms,
      ImportConfig config,
      DailyHours dailyHours,
      ObjectMapper mapper,
      ImportMetrics metrics) {
    this(store, rooms, config, dailyHours, mapper, Clock.systemUTC(), metrics);
  }

  DatasetService(
      DatasetStore store,
      RoomCatalog rooms,
      ImportConfig config,
      DailyHours dailyHours,
      ObjectMapper mapper,
      Clock clock,
      ImportMetrics metrics) {
    this.store = store;
    this.rooms = rooms;
    this.config = config;
    this.dailyHours = dailyHours;
    this.mapper = mapper;
    this.clock = clock;
    this.metrics = metrics;
  }

  /**
   * Reads and stores an export.
   *
   * @throws IllegalArgumentException when the document has no teachers
   */
  public DatasetInfo importExport(PerfokartaExport export, @Nullable String name) {
    long start = System.nanoTime();
    try {
      DatasetInfo info = store(export, name);
      metrics.accepted(Duration.ofNanos(System.nanoTime() - start), info.warnings().size());
      return info;
    } catch (RuntimeException e) {
      metrics.rejected(Duration.ofNanos(System.nanoTime() - start));
      throw e;
    }
  }

  private DatasetInfo store(PerfokartaExport export, @Nullable String name) {
    if (export.getTeachers() == null || export.getTeachers().isEmpty()) {
      throw new IllegalArgumentException("Документът не съдържа преподаватели (teachers).");
    }
    LOG.infof("Import started: %d teachers", export.getTeachers().size());
    ImportResult result = assemble(export);
    OffsetDateTime now = OffsetDateTime.now(clock);
    String displayName =
        name == null || name.isBlank()
            ? "Импорт " + now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))
            : name.trim();
    DatasetInfo info =
        new DatasetInfo(UUID.randomUUID(), displayName, now, result.counts(), result.warnings());
    store.save(info, write(export));
    cache.put(info.id(), result);
    LOG.infof("Import %s finished: %s", info.id(), result.counts());
    return info;
  }

  public List<DatasetInfo> list() {
    return store.list();
  }

  public Optional<DatasetInfo> find(UUID id) {
    return store.find(id);
  }

  /** The weekly classes and everything else derived from a stored export. */
  public Optional<ImportResult> load(UUID id) {
    ImportResult cached = cache.get(id);
    if (cached != null) {
      return Optional.of(cached);
    }
    Optional<ImportResult> result = store.source(id).map(this::read).map(this::assemble);
    result.ifPresent(r -> cache.put(id, r));
    return result;
  }

  /** Reads the export, then appends the impossible input (R6, R12) after the reading warnings. */
  private ImportResult assemble(PerfokartaExport export) {
    List<Room> catalogue = rooms.rooms();
    ImportResult read = new LessonAssembler(config.settings(), catalogue).assemble(export);
    return withFindings(read, Feasibility.check(read.lessons(), catalogue, dailyHours.limits()));
  }

  /** The same result with the findings' messages after its reading warnings. */
  static ImportResult withFindings(ImportResult result, List<FeasibilityFinding> findings) {
    if (findings.isEmpty()) {
      return result;
    }
    List<String> warnings = new ArrayList<>(result.warnings());
    findings.forEach(f -> warnings.add(f.message()));
    return new ImportResult(
        result.lessons(),
        result.teachers(),
        result.courseProjects(),
        result.counts(),
        warnings,
        result.specialties(),
        result.absences(),
        result.partTimeLessons());
  }

  private PerfokartaExport read(String json) {
    try {
      return mapper.readValue(json, PerfokartaExport.class);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }

  private String write(PerfokartaExport export) {
    try {
      return mapper.writeValueAsString(export);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }
}
