package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.export.entity.CancelledDates;
import bg.tuvarna.timetable.export.entity.EarlierPlaces;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.planning.entity.CancellationsChanged;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange.Placement;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.DayOfWeek;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

/** The sheets kept in memory per run and version (ticket #423), with a counting builder. */
class SheetCacheTest {

  private static final OffsetDateTime T0 =
      OffsetDateTime.of(2026, 9, 1, 8, 0, 0, 0, ZoneOffset.UTC);

  private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
  private final Map<UUID, AtomicInteger> builds = new ConcurrentHashMap<>();
  private SheetCache cache = cache(8);

  private SheetCache cache(int size) {
    return new SheetCache(
        id -> {
          builds.computeIfAbsent(id, key -> new AtomicInteger()).incrementAndGet();
          return Optional.of(new SheetCache.Sheets(List.of(), List.of(), Map.of(), List.of()));
        },
        registry,
        size);
  }

  private double built() {
    return registry.counter(SheetCache.BUILT).count();
  }

  private int builds(UUID id) {
    return builds.getOrDefault(id, new AtomicInteger()).get();
  }

  @Test
  void a_run_is_built_once_per_version() {
    TimetableRun run = run(RunStatus.SOLVED, 0);

    SheetCache.Sheets first = cache.sheets(run).orElseThrow();
    SheetCache.Sheets second = cache.sheets(run).orElseThrow();

    assertThat(second).isSameAs(first);
    assertThat(builds(run.id())).isEqualTo(1);
    assertThat(built()).isEqualTo(1.0);
  }

  @Test
  void a_new_version_is_built_again() {
    TimetableRun run = run(RunStatus.SOLVED, 0);
    cache.sheets(run);

    cache.sheets(withVersion(run, 1));
    cache.sheets(withVersion(run, 1));

    assertThat(builds(run.id())).isEqualTo(2);
    assertThat(built()).isEqualTo(2.0);
  }

  @Test
  void a_new_publication_state_is_built_again() {
    TimetableRun draft = run(RunStatus.SOLVED, 0);
    cache.sheets(draft);
    PublicationState published = PublicationState.draft().publish("maria", T0);

    cache.sheets(withPublication(draft, published));
    cache.sheets(withPublication(draft, published.cancel("maria", T0)));

    assertThat(builds(draft.id())).isEqualTo(3);
  }

  @Test
  void a_dropped_run_is_built_again() {
    TimetableRun run = run(RunStatus.SOLVED, 0);
    cache.sheets(run);

    cache.drop(run.id());
    cache.sheets(run);

    assertThat(builds(run.id())).isEqualTo(2);
  }

  @Test
  void saved_settings_drop_every_run() {
    TimetableRun one = run(RunStatus.SOLVED, 0);
    TimetableRun two = run(RunStatus.FAILED, 0);
    cache.sheets(one);
    cache.sheets(two);

    cache.onSettingsChanged(new bg.tuvarna.timetable.settings.entity.SettingsChanged());

    assertThat(cache.entries()).isZero();
    cache.sheets(one);
    cache.sheets(two);
    assertThat(builds(one.id())).isEqualTo(2);
    assertThat(builds(two.id())).isEqualTo(2);
  }

  @Test
  void a_class_that_is_not_held_drops_the_runs_of_its_dataset_only() {
    TimetableRun marked = run(RunStatus.SOLVED, 0);
    TimetableRun other = run(RunStatus.SOLVED, 0);
    cache.sheets(marked);
    cache.sheets(other);

    cache.onCancellationsChanged(new CancellationsChanged(marked.datasetId()));

    assertThat(cache.entries()).isEqualTo(1);
    cache.sheets(marked);
    cache.sheets(other);
    assertThat(builds(marked.id())).isEqualTo(2);
    assertThat(builds(other.id())).isEqualTo(1);
  }

  @Test
  void a_solving_run_is_built_on_every_read_and_never_kept() {
    TimetableRun run = run(RunStatus.SOLVING, 0);

    cache.sheets(run);
    cache.sheets(run);

    assertThat(builds(run.id())).isEqualTo(2);
    assertThat(built()).isEqualTo(2.0);
    assertThat(cache.entries()).isZero();
  }

  @Test
  void with_size_one_two_runs_read_in_turn_are_built_each_time() {
    cache = cache(1);
    TimetableRun one = run(RunStatus.SOLVED, 0);
    TimetableRun two = run(RunStatus.SOLVED, 0);

    for (int i = 0; i < 3; i++) {
      cache.sheets(one);
      assertThat(cache.entries()).isEqualTo(1);
      cache.sheets(two);
      assertThat(cache.entries()).isEqualTo(1);
    }

    assertThat(builds(one.id())).isEqualTo(3);
    assertThat(builds(two.id())).isEqualTo(3);
  }

  @Test
  void the_least_recently_read_run_goes_first() {
    cache = cache(2);
    TimetableRun one = run(RunStatus.SOLVED, 0);
    TimetableRun two = run(RunStatus.SOLVED, 0);
    TimetableRun three = run(RunStatus.SOLVED, 0);
    cache.sheets(one);
    cache.sheets(two);
    cache.sheets(one);

    cache.sheets(three);
    cache.sheets(one);
    cache.sheets(two);

    assertThat(cache.entries()).isEqualTo(2);
    assertThat(builds(one.id())).isEqualTo(1);
    assertThat(builds(two.id())).isEqualTo(2);
  }

  @Test
  void a_size_below_one_is_refused() {
    assertThatThrownBy(() -> cache(0)).isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void ten_parallel_first_reads_build_once() throws Exception {
    CountDownLatch building = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    AtomicInteger count = new AtomicInteger();
    SheetCache slow =
        new SheetCache(
            id -> {
              count.incrementAndGet();
              building.countDown();
              try {
                release.await(5, TimeUnit.SECONDS);
              } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
              }
              return Optional.of(new SheetCache.Sheets(List.of(), List.of(), Map.of(), List.of()));
            },
            registry,
            8);
    TimetableRun run = run(RunStatus.SOLVED, 0);
    ExecutorService pool = Executors.newFixedThreadPool(10);
    try {
      List<Future<Optional<SheetCache.Sheets>>> reads = new ArrayList<>();
      for (int i = 0; i < 10; i++) {
        reads.add(pool.submit(() -> slow.sheets(run)));
      }
      assertThat(building.await(5, TimeUnit.SECONDS)).isTrue();
      Thread.sleep(100);
      release.countDown();
      SheetCache.Sheets first = reads.getFirst().get(5, TimeUnit.SECONDS).orElseThrow();
      for (var read : reads) {
        assertThat(read.get(5, TimeUnit.SECONDS)).containsSame(first);
      }
    } finally {
      pool.shutdownNow();
    }
    assertThat(count).hasValue(1);
    assertThat(built()).isEqualTo(1.0);
  }

  @Test
  void a_failed_build_is_not_kept() {
    AtomicInteger calls = new AtomicInteger();
    SheetCache failing =
        new SheetCache(
            id -> {
              if (calls.incrementAndGet() == 1) {
                throw new IllegalStateException("boom");
              }
              return Optional.empty();
            },
            registry,
            8);
    TimetableRun run = run(RunStatus.SOLVED, 0);

    assertThatThrownBy(() -> failing.sheets(run)).hasMessage("boom");
    assertThat(failing.sheets(run)).isEmpty();
    assertThat(calls).hasValue(2);
  }

  // ------------------------------------------------------------------ earlier places (#894)

  private static final Timeslot MON_1 = new Timeslot(DayOfWeek.MONDAY, 1);
  private static final Timeslot TUE_3 = new Timeslot(DayOfWeek.TUESDAY, 3);

  private final LessonSpec moved = lesson().teacher(T1).groups(A).subject("Алгоритми").spec();
  private final LessonSpec stayed = lesson().teacher(T1).groups(A).subject("Мрежи").spec();
  private final Timetable older = timetable(at(moved, MON_1, HALL), at(stayed, MON_1, HALL));
  private final Timetable newer = timetable(at(moved, TUE_3, HALL_2), at(stayed, MON_1, HALL));

  @Test
  void a_moved_class_of_a_published_run_has_its_earlier_place_on_every_sheet() {
    UUID replaced = UUID.randomUUID();
    TimetableRun published =
        run(RunStatus.SOLVED, 0).with(Publication.Action.PUBLISH, "maria", T0).replacing(replaced);

    EarlierPlaces earlier =
        SheetCache.earlier(
            published, newer, id -> id.equals(replaced) ? Optional.of(older) : Optional.empty());
    SheetCache.Sheets sheets = SheetCache.of(newer, null, CancelledDates.none(), earlier);

    for (List<Sheet> kind : List.of(sheets.sheets(), sheets.rooms())) {
      assertThat(entries(kind, moved))
          .isNotEmpty()
          .extracting(SheetEntry::earlier)
          .containsOnly(new Placement(MON_1, HALL.id()));
      assertThat(entries(kind, stayed)).isNotEmpty().allMatch(entry -> entry.earlier() == null);
    }
  }

  @Test
  void a_draft_a_cancelled_run_and_one_that_replaced_none_have_no_earlier_places() {
    UUID replaced = UUID.randomUUID();
    TimetableRun draft = run(RunStatus.SOLVED, 0);
    TimetableRun published = draft.with(Publication.Action.PUBLISH, "maria", T0);
    TimetableRun cancelled =
        published.replacing(replaced).with(Publication.Action.CANCEL, "maria", T0);
    assertThat(cancelled.replacedTimetableId()).isEqualTo(replaced);

    for (TimetableRun run : List.of(draft, draft.replacing(replaced), published, cancelled)) {
      assertThat(SheetCache.earlier(run, newer, id -> Optional.of(older)))
          .isEqualTo(EarlierPlaces.none());
    }
    assertThat(SheetCache.earlier(published.replacing(replaced), newer, id -> Optional.empty()))
        .isEqualTo(EarlierPlaces.none());
  }

  private static List<SheetEntry> entries(List<Sheet> sheets, LessonSpec spec) {
    return sheets.stream()
        .flatMap(sheet -> sheet.entries().stream())
        .filter(entry -> entry.lessonId().equals(spec.id()))
        .toList();
  }

  private static Lesson at(LessonSpec spec, Timeslot slot, Room room) {
    Lesson lesson = new Lesson(spec, List.of(HALL, HALL_2));
    lesson.setTimeslot(slot);
    lesson.setRoom(room);
    return lesson;
  }

  private static Timetable timetable(Lesson... lessons) {
    return new Timetable(
        List.of(MON_1, TUE_3),
        List.of(HALL, HALL_2),
        List.of(),
        List.of(T1),
        new ArrayList<>(List.of(lessons)),
        ConstraintWeights.defaults().overrides());
  }

  private static TimetableRun run(RunStatus status, int version) {
    return new TimetableRun(
        UUID.randomUUID(),
        UUID.randomUUID(),
        status,
        T0,
        null,
        60,
        1,
        0,
        null,
        null,
        status == RunStatus.SOLVED ? PublicationState.draft() : null,
        version);
  }

  private static TimetableRun withVersion(TimetableRun run, int version) {
    return new TimetableRun(
        run.id(),
        run.datasetId(),
        run.status(),
        run.createdAt(),
        run.finishedAt(),
        run.timeLimitSeconds(),
        run.lessonCount(),
        run.unassigned(),
        run.score(),
        run.error(),
        run.publication(),
        version);
  }

  private static TimetableRun withPublication(TimetableRun run, PublicationState publication) {
    return new TimetableRun(
        run.id(),
        run.datasetId(),
        run.status(),
        run.createdAt(),
        run.finishedAt(),
        run.timeLimitSeconds(),
        run.lessonCount(),
        run.unassigned(),
        run.score(),
        run.error(),
        publication,
        run.version());
  }
}
