package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.jspecify.annotations.Nullable;

/** Imports perfokarta exports and turns stored ones into weekly classes. */
@ApplicationScoped
public class DatasetService {

  private final DatasetStore store;
  private final RoomCatalog rooms;
  private final ImportConfig config;
  private final ObjectMapper mapper;
  private final Clock clock;
  private final Map<UUID, ImportResult> cache = new ConcurrentHashMap<>();

  @Inject
  public DatasetService(
      DatasetStore store, RoomCatalog rooms, ImportConfig config, ObjectMapper mapper) {
    this(store, rooms, config, mapper, Clock.systemUTC());
  }

  DatasetService(
      DatasetStore store,
      RoomCatalog rooms,
      ImportConfig config,
      ObjectMapper mapper,
      Clock clock) {
    this.store = store;
    this.rooms = rooms;
    this.config = config;
    this.mapper = mapper;
    this.clock = clock;
  }

  /**
   * Reads and stores an export.
   *
   * @throws IllegalArgumentException when the document has no teachers
   */
  public DatasetInfo importExport(PerfokartaExport export, @Nullable String name) {
    if (export.getTeachers() == null || export.getTeachers().isEmpty()) {
      throw new IllegalArgumentException("Документът не съдържа преподаватели (teachers).");
    }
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

  private ImportResult assemble(PerfokartaExport export) {
    return new LessonAssembler(config.settings(), rooms.rooms()).assemble(export);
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
