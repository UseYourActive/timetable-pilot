package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.planning.control.DailyHours;
import bg.tuvarna.timetable.planning.control.FixedRooms;
import bg.tuvarna.timetable.planning.control.ProblemBuilder;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.RoomsChanged;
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
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

/** Import and load without a database: the store is kept in memory. */
class DatasetServiceTest {

  private static final Clock CLOCK =
      Clock.fixed(Instant.parse("2026-09-15T08:30:00Z"), ZoneOffset.UTC);
  private static final PerfokartaExport SAMPLE = Fixtures.sampleExport();

  private final ObjectMapper mapper = Fixtures.mapper();
  private final MemoryStore store = new MemoryStore(mapper);
  private final DatasetService service =
      new DatasetService(
          store,
          FixedRooms.of(Fixtures.rooms()),
          new SampleConfig(),
          DailyHours.of(DailyHoursLimits.DEFAULT),
          mapper,
          CLOCK,
          ImportMetrics.unregistered());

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
  void impossible_input_follows_the_reading_warnings() {
    ImportResult read = new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(SAMPLE);
    FeasibilityFinding finding = new FeasibilityFinding("R6", "R6: група – 32 ч.");

    ImportResult merged = DatasetService.withFindings(read, List.of(finding));

    assertThat(read.warnings()).isNotEmpty();
    assertThat(merged.warnings())
        .startsWith(read.warnings().toArray(String[]::new))
        .endsWith("R6: група – 32 ч.")
        .hasSize(read.warnings().size() + 1);
    assertThat(merged.lessons()).isEqualTo(read.lessons());
    assertThat(merged.counts()).isEqualTo(read.counts());
    assertThat(merged.partTimeLessons()).isEqualTo(read.partTimeLessons());
    assertThat(DatasetService.withFindings(read, List.of())).isSameAs(read);
  }

  @Test
  void an_import_reports_an_overloaded_subgroup_and_a_reload_gives_the_same_warnings() {
    DatasetInfo info = service.importExport(Fixtures.overloadedExport(), "претоварена");

    assertThat(info.warnings())
        .anyMatch(w -> w.startsWith("R6: СИТ 1к. 1а – 32 ч. в седмица 1, а най-много 30"));
    UUID id = UUID.randomUUID();
    store.sources.put(id, Fixtures.overloadedJson());
    assertThat(service.load(id).orElseThrow().warnings()).isEqualTo(info.warnings());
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

  @Test
  void the_escape_of_character_0_is_told_from_its_spelling() {
    assertThat(DatasetService.hasCharacterZero("{\"a\":\"\\u0000\"}")).isTrue();
    assertThat(DatasetService.hasCharacterZero("\\u0000")).isTrue();
    assertThat(DatasetService.hasCharacterZero("\\\\\\u0000")).isTrue();
    assertThat(DatasetService.hasCharacterZero("\\\\u0000 \\u0000")).isTrue();
    assertThat(DatasetService.hasCharacterZero("{\"a\":\"\\\\u0000\"}")).isFalse();
    assertThat(DatasetService.hasCharacterZero("{\"a\":\"0000\"}")).isFalse();
  }

  // ------------------------------------------------------------------ corrected rooms (#891)

  private static final String LAB = "408 ТВ";
  private static final String DEPARTMENT_LABS = "Зала на СИТ";

  private final AtomicReference<List<Room>> catalogue = new AtomicReference<>(Fixtures.rooms());

  /** Runs once in the middle of assembling, after the rooms were read. */
  private Runnable whileAssembling = () -> {};

  private final DatasetService changing =
      new DatasetService(
          store,
          FixedRooms.from(() -> {
            List<Room> read = catalogue.get();
            Runnable now = whileAssembling;
            whileAssembling = () -> {};
            now.run();
            return read;
          }),
          new SampleConfig(),
          DailyHours.of(DailyHoursLimits.DEFAULT),
          mapper,
          CLOCK,
          ImportMetrics.unregistered());

  /** The lab becomes a seminar room and the change is announced. */
  private void retypeLab() {
    Room lab = room(LAB);
    catalogue.set(
        FixedRooms.with(
            catalogue.get(),
            new Room(LAB, RoomType.SEMINAR_ROOM, lab.capacity(), true, true, lab.department())));
    changing.onRoomsChanged(new RoomsChanged());
  }

  private Room room(String id) {
    return catalogue.get().stream().filter(r -> r.id().equals(id)).findFirst().orElseThrow();
  }

  /** The classes that may use every lab of the department, so also the one that is retyped. */
  private static List<LessonSpec> departmentClasses(ImportResult result) {
    return result.lessons().stream()
        .filter(spec -> spec.allowedRoomIds().containsAll(Set.of(LAB, "201 ТВ", "404 ТВ")))
        .toList();
  }

  @Test
  void after_a_room_change_an_import_is_assembled_again() {
    assertThat(Fixtures.sampleJson()).contains(DEPARTMENT_LABS);
    UUID id = changing.importExport(SAMPLE, "зали").id();
    List<String> before =
        departmentClasses(changing.load(id).orElseThrow()).stream().map(LessonSpec::id).toList();
    assertThat(before).isNotEmpty();
    assertThat(store.reads).isZero();

    retypeLab();

    ImportResult after = changing.load(id).orElseThrow();
    assertThat(store.reads).isEqualTo(1);
    assertThat(after.lessons())
        .filteredOn(spec -> before.contains(spec.id()))
        .hasSameSizeAs(before)
        .allSatisfy(spec -> {
          assertThat(spec.allowedRoomIds()).contains("201 ТВ").doesNotContain(LAB);
          assertThat(ProblemBuilder.candidateRooms(spec, catalogue.get()))
              .extracting(Room::id)
              .doesNotContain(LAB);
        });
    assertThat(changing.load(id).orElseThrow()).isSameAs(after);
  }

  @Test
  void an_import_assembled_during_a_room_change_does_not_keep_the_old_rooms() {
    whileAssembling = this::retypeLab;
    UUID imported = changing.importExport(SAMPLE, "зали").id();
    assertThat(departmentClasses(changing.load(imported).orElseThrow())).isEmpty();

    catalogue.set(Fixtures.rooms());
    changing.onRoomsChanged(new RoomsChanged());
    whileAssembling = this::retypeLab;
    assertThat(departmentClasses(changing.load(imported).orElseThrow())).isNotEmpty();
    assertThat(departmentClasses(changing.load(imported).orElseThrow())).isEmpty();
  }

  @Test
  void a_new_import_whose_class_names_only_a_closed_room_gets_a_note_and_the_room_is_known() {
    List<String> open = changing.importExport(SAMPLE, "отворена").warnings();
    LessonSpec spec =
        changing.load(changing.importExport(SAMPLE, "x").id()).orElseThrow().lessons().stream()
            .filter(s -> s.allowedRoomIds().size() == 1)
            .filter(s -> catalogue.get().stream().anyMatch(s::accepts))
            .findFirst()
            .orElseThrow();
    String named = spec.allowedRoomIds().iterator().next();
    catalogue.set(FixedRooms.with(catalogue.get(), FixedRooms.closed(room(named))));

    List<String> closed = changing.importExport(SAMPLE, "затворена").warnings();

    List<String> added = new ArrayList<>(closed);
    added.removeAll(open);
    assertThat(added)
        .isNotEmpty()
        .allMatch(note -> note.startsWith("R12: няма зала за ") && note.contains(named))
        .anyMatch(note -> note.contains(spec.subject()));
    assertThat(closed).filteredOn(note -> note.startsWith("Непозната зала"))
        .isEqualTo(open.stream().filter(note -> note.startsWith("Непозната зала")).toList());
  }
}
