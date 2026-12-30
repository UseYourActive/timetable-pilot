package bg.tuvarna.timetable.students.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.LocalDate;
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
import java.util.function.Function;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** The published exam schedules kept in memory (ticket #970), with a counting builder. */
class PublishedExamsTest {

  private static final OffsetDateTime T0 =
      OffsetDateTime.of(2027, 1, 1, 8, 0, 0, 0, ZoneOffset.UTC);

  private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
  private final Map<UUID, AtomicInteger> builds = new ConcurrentHashMap<>();
  private final PublishedExams exams = keeping(id -> Optional.of(schedule()));

  private PublishedExams keeping(Function<UUID, Optional<ExamSchedule>> builder) {
    return new PublishedExams(
        id -> {
          builds.computeIfAbsent(id, key -> new AtomicInteger()).incrementAndGet();
          return builder.apply(id);
        },
        registry);
  }

  private int builds(ExamRun run) {
    return builds.getOrDefault(run.id(), new AtomicInteger()).get();
  }

  private double built() {
    return registry.counter(PublishedExams.BUILT).count();
  }

  @Test
  void a_run_is_built_once_per_version() {
    ExamRun run = run(UUID.randomUUID(), 0);
    PublishedExams.Kept first = exams.exams(run).orElseThrow();

    assertThat(exams.exams(run)).containsSame(first);
    assertThat(builds(run)).isEqualTo(1);

    ExamRun edited = run(run.id(), 1);
    assertThat(exams.exams(edited).orElseThrow()).isNotSameAs(first);
    exams.exams(edited);

    assertThat(builds(run)).isEqualTo(2);
    assertThat(built()).isEqualTo(2.0);
    assertThat(exams.entries()).isEqualTo(1);
  }

  @Test
  void twelve_runs_read_in_turn_are_built_once_each() {
    List<ExamRun> runs = Stream.generate(() -> run(UUID.randomUUID(), 0)).limit(12).toList();

    for (int i = 0; i < 3; i++) {
      exams.keepOnly(runs);
      runs.forEach(exams::exams);
    }

    assertThat(runs).allMatch(run -> builds(run) == 1);
    assertThat(built()).isEqualTo(12.0);
    assertThat(exams.entries()).isEqualTo(12);
  }

  @Test
  void a_run_that_is_no_longer_published_is_forgotten() {
    ExamRun stays = run(UUID.randomUUID(), 0);
    ExamRun goes = run(UUID.randomUUID(), 0);
    exams.exams(stays);
    exams.exams(goes);

    exams.keepOnly(List.of(stays));

    assertThat(exams.entries()).isEqualTo(1);
    exams.exams(stays);
    exams.exams(goes);
    assertThat(builds(stays)).isEqualTo(1);
    assertThat(builds(goes)).isEqualTo(2);
  }

  @Test
  void ten_parallel_first_reads_build_once() throws Exception {
    CountDownLatch building = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    PublishedExams slow =
        keeping(id -> {
          building.countDown();
          await(release);
          return Optional.of(schedule());
        });
    ExamRun run = run(UUID.randomUUID(), 0);
    ExecutorService pool = Executors.newFixedThreadPool(10);
    try {
      List<Future<Optional<PublishedExams.Kept>>> reads = new ArrayList<>();
      for (int i = 0; i < 10; i++) {
        reads.add(pool.submit(() -> slow.exams(run)));
      }
      assertThat(building.await(5, TimeUnit.SECONDS)).isTrue();
      release.countDown();
      PublishedExams.Kept first = reads.getFirst().get(5, TimeUnit.SECONDS).orElseThrow();
      for (var read : reads) {
        assertThat(read.get(5, TimeUnit.SECONDS)).containsSame(first);
      }
    } finally {
      pool.shutdownNow();
    }
    assertThat(builds(run)).isEqualTo(1);
    assertThat(built()).isEqualTo(1.0);
  }

  @Test
  void a_failed_build_is_not_kept() {
    ExamRun run = run(UUID.randomUUID(), 0);
    PublishedExams failing =
        keeping(id -> {
          if (builds(run) == 1) {
            throw new IllegalStateException("boom");
          }
          return Optional.of(schedule());
        });

    assertThatThrownBy(() -> failing.exams(run))
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("boom");
    assertThat(failing.entries()).isZero();
    assertThat(built()).isZero();

    assertThat(failing.exams(run)).isPresent();
    assertThat(builds(run)).isEqualTo(2);
  }

  @Test
  void an_error_of_the_build_ends_the_wait_and_is_not_kept() {
    PublishedExams failing =
        keeping(id -> {
          throw new StackOverflowError("deep");
        });
    ExamRun run = run(UUID.randomUUID(), 0);

    assertThatThrownBy(() -> failing.exams(run)).hasRootCauseInstanceOf(StackOverflowError.class);
    assertThat(failing.entries()).isZero();
  }

  @Test
  void a_run_without_a_session_document_is_empty() {
    PublishedExams none = keeping(id -> Optional.empty());

    assertThat(none.exams(run(UUID.randomUUID(), 0))).isEmpty();
  }

  private static void await(CountDownLatch latch) {
    try {
      assertThat(latch.await(5, TimeUnit.SECONDS)).isTrue();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(e);
    }
  }

  private static ExamSchedule schedule() {
    LocalDate first = LocalDate.of(2027, 1, 11);
    return new ExamSchedule(
        new ExamSession(ExamKind.REGULAR, StudyForm.FULL_TIME, first, first.plusDays(20), 3, 2),
        List.of(),
        List.of(),
        List.of(),
        ConstraintWeightOverrides.none());
  }

  private static ExamRun run(UUID id, int version) {
    return new ExamRun(
        id,
        UUID.randomUUID(),
        RunStatus.SOLVED,
        T0,
        T0,
        10,
        1,
        0,
        "0hard/0soft",
        null,
        PublicationState.draft().publish("staff", T0),
        version);
  }
}
