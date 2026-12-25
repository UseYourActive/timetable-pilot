package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.planning.control.FixedRooms;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Import and load without a database: the store is kept in memory. */
class DatasetServiceTest {

  private static final Clock CLOCK =
      Clock.fixed(Instant.parse("2026-09-15T08:30:00Z"), ZoneOffset.UTC);
  private static final PerfokartaExport SAMPLE = Fixtures.sampleExport();

  private final ObjectMapper mapper = Fixtures.mapper();
  private final MemoryStore store = new MemoryStore(mapper);
  private final DatasetService service =
      new DatasetService(store, FixedRooms.of(Fixtures.rooms()), new SampleConfig(), mapper, CLOCK);

  @Test
  void an_export_without_teachers_is_rejected_and_nothing_is_stored() {
    PerfokartaExport empty = new PerfokartaExport();
    empty.setTeachers(List.of());

    assertThatThrownBy(() -> service.importExport(empty, "празно"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("teachers");
    assertThatThrownBy(() -> service.importExport(new PerfokartaExport(), "липсва"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(store.sources).isEmpty();
  }

  @Test
  void an_import_stores_the_export_and_returns_its_summary() throws Exception {
    DatasetInfo info = service.importExport(SAMPLE, "  АИ и СИТ  ");

    assertThat(info.name()).isEqualTo("АИ и СИТ");
    assertThat(info.importedAt().toInstant()).isEqualTo(CLOCK.instant());
    assertThat(info.counts().lessons()).isPositive();
    assertThat(store.saved).containsExactly(info);
    assertThat(mapper.readValue(store.sources.get(info.id()), PerfokartaExport.class))
        .isEqualTo(SAMPLE);
    assertThat(service.list()).containsExactly(info);
    assertThat(service.find(info.id())).contains(info);
    assertThat(service.find(UUID.randomUUID())).isEmpty();
  }

  @Test
  void an_import_without_a_name_is_named_after_its_time() {
    assertThat(service.importExport(SAMPLE, null).name()).isEqualTo("Импорт 2026-09-15 08:30");
    assertThat(service.importExport(SAMPLE, "   ").name()).isEqualTo("Импорт 2026-09-15 08:30");
  }

  @Test
  void a_fresh_import_loads_from_the_cache_without_reading_the_store() {
    DatasetInfo info = service.importExport(SAMPLE, "кеш");

    ImportResult loaded = service.load(info.id()).orElseThrow();

    assertThat(store.reads).isZero();
    assertThat(loaded.counts()).isEqualTo(info.counts());
  }

  @Test
  void a_stored_export_is_assembled_once_and_then_cached() {
    UUID id = UUID.randomUUID();
    store.sources.put(id, Fixtures.sampleJson());

    ImportResult first = service.load(id).orElseThrow();
    ImportResult second = service.load(id).orElseThrow();

    assertThat(first.lessons()).isNotEmpty();
    assertThat(first.teachers()).isNotEmpty();
    assertThat(second).isSameAs(first);
    assertThat(store.reads).isEqualTo(1);
  }

  @Test
  void an_unknown_dataset_loads_nothing_and_is_not_cached() {
    UUID id = UUID.randomUUID();

    assertThat(service.load(id)).isEmpty();
    assertThat(service.load(id)).isEmpty();
    assertThat(store.reads).isEqualTo(2);
  }

  @Test
  void a_stored_document_that_is_not_json_fails_to_load() {
    UUID id = UUID.randomUUID();
    store.sources.put(id, "not json");

    assertThatThrownBy(() -> service.load(id)).isInstanceOf(UncheckedIOException.class);
  }

  /** A store without a database. */
  static final class MemoryStore extends DatasetStore {
    final Map<UUID, String> sources = new LinkedHashMap<>();
    final List<DatasetInfo> saved = new ArrayList<>();
    int reads;

    MemoryStore(ObjectMapper mapper) {
      super(null, mapper);
    }

    @Override
    public void save(DatasetInfo info, String sourceJson) {
      saved.add(info);
      sources.put(info.id(), sourceJson);
    }

    @Override
    public List<DatasetInfo> list() {
      return List.copyOf(saved);
    }

    @Override
    public Optional<DatasetInfo> find(UUID id) {
      return saved.stream().filter(info -> info.id().equals(id)).findFirst();
    }

    @Override
    public Optional<String> source(UUID id) {
      reads++;
      return Optional.ofNullable(sources.get(id));
    }
  }

  /** The settings of application.properties. */
  static final class SampleConfig implements ImportConfig {
    private final ImportSettings settings = Fixtures.settings();

    @Override
    public ImportSettings settings() {
      return settings;
    }

    @Override
    public int subgroupSize() {
      return settings.subgroupSize();
    }

    @Override
    public List<String> maritimeSpecialties() {
      return settings.maritimeSpecialties();
    }

    @Override
    public List<String> longClassSpecialties() {
      return List.of("Корабоводене");
    }

    @Override
    public int maritimeLastWeek() {
      return 10;
    }

    @Override
    public int finalYearCourse() {
      return 4;
    }

    @Override
    public int finalYearLastWeek() {
      return 10;
    }

    @Override
    public Optional<String> specialtiesFile() {
      return Optional.empty();
    }

    @Override
    public Optional<String> biweeklyFile() {
      return Optional.empty();
    }
  }
}
