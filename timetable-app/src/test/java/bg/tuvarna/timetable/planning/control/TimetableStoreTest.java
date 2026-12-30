package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.SqlRecorder;
import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
import io.opentelemetry.api.trace.TraceFlags;
import io.opentelemetry.api.trace.TraceState;
import io.opentelemetry.context.Scope;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Solver runs kept through Panache: the solution JSONB round trip and runs a restart cut off. */
@QuarkusTest
@Tag("component")
class TimetableStoreTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject LessonCancellationStore cancellations;
  @Inject LessonCancellationService lessons;
  @Inject DatasetStore datasets;
  @Inject ObjectMapper mapper;
  @Inject EntityManager entityManager;

  @Test
  void a_finished_run_writes_exactly_one_planning_finished_event() {
    TimetableRun run = solving(dataset());
    store.create(run);
    OffsetDateTime finished = run.createdAt().plusSeconds(5);

    store.finish(run.id(), RunStatus.SOLVED, finished, "0hard/0soft", "[]", null);

    assertThat(store.events(run.id()))
        .singleElement()
        .satisfies(event -> {
          assertThat(event.type()).isEqualTo(OutboxEvent.PLANNING_FINISHED);
          assertThat(event.timetableId()).isEqualTo(run.id());
          assertThat(event.createdAt()).isEqualTo(finished);
          assertThat(event.state()).isEqualTo(OutboxEvent.State.PENDING);
          assertThat(event.handledAt()).isNull();
        });
  }

  @Test
  void an_edit_saves_at_the_loaded_version_only_and_raises_it() {
    TimetableRun run = solving(dataset());
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);
    assertThat(store.find(run.id()).orElseThrow().version()).isZero();
    assertThat(store.find(run.id()).orElseThrow().unassigned()).isEqualTo(2);
    String moved =
        "[{\"lessonId\":\"L1\",\"day\":\"MONDAY\",\"startHour\":1,\"roomId\":\"608 Е\"}]";

    assertThat(store.saveEdit(run.id(), 0, "-1hard/0soft", moved, 1)).contains(1);
    assertThatThrownBy(() -> store.saveEdit(run.id(), 0, "0hard/0soft", "[]", 0))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContaining("версия 0, текуща 1");

    TimetableRun saved = store.find(run.id()).orElseThrow();
    assertThat(saved.version()).isEqualTo(1);
    assertThat(saved.score()).isEqualTo("-1hard/0soft");
    assertThat(saved.unassigned()).isEqualTo(1);
    assertThat(store.list()).filteredOn(r -> r.id().equals(run.id())).containsExactly(saved);
    assertThat(store.solutionJson(run.id()).orElseThrow()).contains("L1");
    assertThat(store.saveEdit(UUID.randomUUID(), 0, "0hard/0soft", "[]", 0)).isEmpty();
  }

  @Test
  void a_saved_move_writes_one_more_event_and_saved_pins_write_none() {
    TimetableRun run = solving(dataset());
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);

    assertThat(store.savePins(run.id(), 0, "0hard/0soft", "[]", 0)).contains(1);
    assertThat(store.events(run.id())).hasSize(1);

    assertThat(store.saveEdit(run.id(), 1, "-1hard/0soft", "[]", 0)).contains(2);
    assertThat(store.events(run.id()))
        .hasSize(2)
        .allSatisfy(event -> {
          assertThat(event.type()).isEqualTo(OutboxEvent.PLANNING_FINISHED);
          assertThat(event.state()).isEqualTo(OutboxEvent.State.PENDING);
        });

    assertThatThrownBy(() -> store.saveEdit(run.id(), 1, "0hard/0soft", "[]", 0))
        .isInstanceOf(EditConflictException.class);
    assertThat(store.saveEdit(UUID.randomUUID(), 0, "0hard/0soft", "[]", 0)).isEmpty();
    assertThat(store.events(run.id())).hasSize(2);
  }

  @Test
  void when_saving_a_move_fails_neither_the_move_nor_the_event_is_stored() {
    TimetableRun run = solving(dataset());
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);
    String tooLongForTheScoreColumn = "x".repeat(101);
    String moved = "[{\"lessonId\":\"L1\"}]";

    assertThatThrownBy(() -> store.saveEdit(run.id(), 0, tooLongForTheScoreColumn, moved, 0))
        .isInstanceOf(RuntimeException.class);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(found -> {
          assertThat(found.version()).isZero();
          assertThat(found.score()).isEqualTo("0hard/0soft");
        });
    assertThat(store.solutionJson(run.id())).contains("[]");
    assertThat(store.events(run.id())).hasSize(1);
  }

  @Test
  void when_writing_the_event_fails_the_move_is_not_stored() {
    TimetableRun run = solving(dataset());
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);
    String tooLongForTheRequestColumn = "x".repeat(65);

    assertThatThrownBy(() ->
            RequestNumber.within(
                tooLongForTheRequestColumn,
                () -> store.saveEdit(run.id(), 0, "-1hard/0soft", "[]", 0)))
        .isInstanceOf(RuntimeException.class);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(found -> {
          assertThat(found.version()).isZero();
          assertThat(found.score()).isEqualTo("0hard/0soft");
        });
    assertThat(store.events(run.id())).hasSize(1);
  }

  @Test
  void a_withdrawn_record_writes_one_event_per_draft_and_published_timetable_of_the_dataset() {
    UUID dataset = dataset();
    UUID published = ended(dataset, RunStatus.SOLVED);
    store.transition(published, Publication.Action.PUBLISH, "maria", now());
    UUID draft = ended(dataset, RunStatus.SOLVED);
    UUID secondDraft = ended(dataset, RunStatus.SOLVED);
    UUID failed = ended(dataset, RunStatus.FAILED);
    UUID otherDataset = ended(dataset(), RunStatus.SOLVED);
    TimetableRun solving = solving(dataset);
    store.create(solving);
    UUID cancelled = ended(dataset, RunStatus.SOLVED);
    // Publishing it also cancels the first published one.
    store.transition(cancelled, Publication.Action.PUBLISH, "maria", now());
    store.transition(cancelled, Publication.Action.CANCEL, "maria", now());
    UUID publishedNow = ended(dataset, RunStatus.SOLVED);
    store.transition(publishedNow, Publication.Action.PUBLISH, "maria", now());
    LessonCancellation record = record(dataset);
    cancellations.save(record);

    assertThat(lessons.restore(draft, record.id())).isTrue();

    assertThat(List.of(publishedNow, draft, secondDraft))
        .allSatisfy(id -> assertThat(store.events(id)).hasSize(2));
    assertThat(List.of(published, cancelled, otherDataset))
        .allSatisfy(id -> assertThat(store.events(id)).hasSize(1));
    assertThat(List.of(failed, solving.id()))
        .allSatisfy(id -> assertThat(store.events(id)).isEmpty());
  }

  @Test
  void when_writing_the_events_fails_the_record_is_not_withdrawn() {
    UUID dataset = dataset();
    UUID draft = ended(dataset, RunStatus.SOLVED);
    LessonCancellation record = record(dataset);
    cancellations.save(record);
    String tooLongForTheRequestColumn = "x".repeat(65);

    assertThatThrownBy(() ->
            RequestNumber.within(
                tooLongForTheRequestColumn, () -> lessons.restore(draft, record.id())))
        .isInstanceOf(RuntimeException.class);

    assertThat(cancellations.list(dataset)).containsExactly(record);
    assertThat(store.events(draft)).hasSize(1);
  }

  private static LessonCancellation record(UUID dataset) {
    return new LessonCancellation(
        UUID.randomUUID(), dataset, "L1", LocalDate.of(2026, 9, 28), 3, now(), "maria");
  }

  private UUID ended(UUID dataset, RunStatus status) {
    TimetableRun run = solving(dataset);
    store.create(run);
    store.finish(run.id(), status, run.createdAt(), null, "[]", null);
    return run.id();
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
  }

  @Test
  void only_a_solved_draft_can_be_edited() {
    TimetableRun solving = solving(dataset());
    store.create(solving);
    assertThatThrownBy(() -> store.saveEdit(solving.id(), 0, "0hard/0soft", "[]", 0))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContaining("не е завършен успешно");

    TimetableRun published = solving(dataset());
    store.create(published);
    store.finish(
        published.id(), RunStatus.SOLVED, published.createdAt(), "0hard/0soft", "[]", null);
    store.transition(
        published.id(),
        Publication.Action.PUBLISH,
        Publication.UNKNOWN_USER,
        published.createdAt());
    assertThatThrownBy(() -> store.saveEdit(published.id(), 0, "-1hard/0soft", "[]", 0))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContaining("публикуван");
    assertThat(store.find(published.id()).orElseThrow().version()).isZero();
  }

  @Test
  void a_failed_run_writes_no_event() {
    TimetableRun failed = solving(dataset());
    store.create(failed);
    TimetableRun interrupted = solving(dataset());
    store.create(interrupted);

    store.finish(failed.id(), RunStatus.FAILED, failed.createdAt(), null, null, "boom");
    service.onStart(null);

    assertThat(store.find(interrupted.id())).map(TimetableRun::status).contains(RunStatus.FAILED);
    assertThat(store.events(failed.id())).isEmpty();
    assertThat(store.events(interrupted.id())).isEmpty();
  }

  @Test
  void when_saving_the_result_fails_neither_result_nor_event_is_stored() {
    TimetableRun run = solving(dataset());
    store.create(run);
    String tooLongForTheScoreColumn = "x".repeat(101);

    assertThatThrownBy(() ->
            store.finish(
                run.id(),
                RunStatus.SOLVED,
                run.createdAt().plusSeconds(5),
                tooLongForTheScoreColumn,
                "[]",
                null))
        .isInstanceOf(RuntimeException.class);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(found -> {
          assertThat(found.status()).isEqualTo(RunStatus.SOLVING);
          assertThat(found.score()).isNull();
        });
    assertThat(store.solutionJson(run.id())).isEmpty();
    assertThat(store.events(run.id())).isEmpty();
  }

  @Test
  void events_are_stored_in_the_database_and_survive_a_restart() {
    TimetableRun run = solving(dataset());
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);

    service.onStart(null);

    assertThat(pendingEventsInTheTable(run.id())).isEqualTo(1L);
    assertThat(store.events(run.id()))
        .singleElement()
        .extracting(OutboxEvent::state)
        .isEqualTo(OutboxEvent.State.PENDING);
  }

  @Test
  void the_event_keeps_the_trace_of_the_run_that_wrote_it() {
    TimetableRun run = solving(dataset());
    store.create(run);
    SpanContext request =
        SpanContext.create(
            "4bf92f3577b34da6a3ce929d0e0e4736",
            "00f067aa0ba902b7",
            TraceFlags.getSampled(),
            TraceState.getDefault());

    try (Scope ignored = Span.wrap(request).makeCurrent()) {
      store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);
    }

    assertThat(traceParentInTheTable(run.id()))
        .isEqualTo("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
  }

  @Test
  void without_a_trace_the_event_has_none() {
    TimetableRun run = solving(dataset());
    store.create(run);

    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);

    assertThat(traceParentInTheTable(run.id())).isNull();
  }

  private @Nullable Object traceParentInTheTable(UUID timetableId) {
    return QuarkusTransaction.requiringNew()
        .call(() ->
            entityManager
                .createNativeQuery("select trace_parent from outbox_event where timetable_id = :id")
                .setParameter("id", timetableId)
                .getSingleResult());
  }

  /** Read with plain SQL, past the persistence context, as the export service will. */
  private long pendingEventsInTheTable(UUID timetableId) {
    return QuarkusTransaction.requiringNew()
        .call(() ->
            ((Number)
                    entityManager
                        .createNativeQuery(
                            "select count(*) from outbox_event where timetable_id = :id"
                                + " and event_type = 'planning-finished' and state = 'PENDING'")
                        .setParameter("id", timetableId)
                        .getSingleResult())
                .longValue());
  }

  @Test
  void an_unfinished_run_is_marked_as_failed_at_startup() {
    // A re-solve that started with both classes placed; nothing of it is stored.
    TimetableRun run = solving(dataset()).withProgress(null, 0);
    store.create(run);

    service.onStart(null);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(found -> {
          assertThat(found.status()).isEqualTo(RunStatus.FAILED);
          assertThat(found.unassigned()).isEqualTo(found.lessonCount());
          assertThat(found.finishedAt()).isNotNull();
          assertThat(found.error()).isEqualTo("Прекъснато от рестарт");
          assertThat(found.createdAt()).isEqualTo(run.createdAt());
        });
  }

  @Test
  void a_finished_run_keeps_its_score_and_assignments_unchanged() throws Exception {
    TimetableRun run = solving(dataset());
    store.create(run);
    String solution =
        "[{\"lessonId\":\"L-1\",\"day\":\"MONDAY\",\"hour\":1,\"roomId\":\"408 ТВ\"},"
            + "{\"lessonId\":\"L-2\",\"day\":null,\"hour\":null,\"roomId\":null}]";
    OffsetDateTime finished = run.createdAt().plusSeconds(5);

    store.finish(run.id(), RunStatus.SOLVED, finished, "0hard/-3soft", solution, null, null, 1);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(found -> {
          assertThat(found.status()).isEqualTo(RunStatus.SOLVED);
          assertThat(found.finishedAt()).isEqualTo(finished);
          assertThat(found.score()).isEqualTo("0hard/-3soft");
          assertThat(found.unassigned()).isEqualTo(1);
          assertThat(found.error()).isNull();
          assertThat(found.publication()).isEqualTo(PublicationState.draft());
        });
    assertThat(store.solutionJson(run.id())).isPresent();
    assertThat(mapper.readTree(store.solutionJson(run.id()).orElseThrow()))
        .isEqualTo(mapper.readTree(solution));
    assertThat(store.list()).extracting(TimetableRun::id).contains(run.id());
  }

  @Test
  void a_run_without_a_solution_has_no_assignments() {
    TimetableRun run = solving(dataset());
    store.create(run);

    store.finish(run.id(), RunStatus.FAILED, run.createdAt(), null, null, "boom");

    assertThat(store.solutionJson(run.id())).isEmpty();
    assertThat(store.solutionJson(UUID.randomUUID())).isEmpty();
    assertThat(store.find(run.id())).map(TimetableRun::error).contains("boom");
    assertThat(store.find(run.id())).map(TimetableRun::publication).isEmpty();
  }

  @Test
  void listing_and_finding_runs_does_not_select_the_solution() {
    TimetableRun run = solving(dataset());
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);

    List<TimetableRun> listed;
    TimetableRun found;
    List<String> statements;
    SqlRecorder.start();
    try {
      listed = store.list();
      found = store.find(run.id()).orElseThrow();
    } finally {
      statements = SqlRecorder.stop();
    }

    assertThat(statements)
        .hasSizeGreaterThanOrEqualTo(2)
        .noneMatch(sql -> sql.toLowerCase(Locale.ROOT).contains("solution"));
    assertThat(listed).contains(found);
  }

  @Test
  void runs_are_listed_newest_first() {
    UUID dataset = dataset();
    TimetableRun first = solving(dataset);
    store.create(first);
    TimetableRun second = solving(dataset);
    store.create(second);

    assertThat(store.list())
        .filteredOn(run -> run.datasetId().equals(dataset))
        .isSortedAccordingTo(Comparator.comparing(TimetableRun::createdAt).reversed())
        .containsExactlyInAnyOrder(first, second);
  }

  @Test
  void a_publish_stores_the_published_timetable_it_replaces() {
    UUID dataset = dataset();
    UUID first = solved(dataset);
    UUID second = solved(dataset);
    UUID third = solved(dataset);
    UUID other = solved(dataset());

    assertThat(publish(first).replacedTimetableId()).isNull();
    assertThat(publish(other).replacedTimetableId()).isNull();
    assertThat(publish(second).replacedTimetableId()).isEqualTo(first);
    assertThat(publish(third).replacedTimetableId()).isEqualTo(second);

    assertThat(replacedBy(first)).isNull();
    assertThat(replacedBy(other)).isNull();
    assertThat(replacedBy(second)).isEqualTo(first);
    assertThat(replacedBy(third)).isEqualTo(second);
    assertThat(store.list())
        .filteredOn(run -> run.id().equals(third))
        .extracting(TimetableRun::replacedTimetableId)
        .containsExactly(second);
  }

  @Test
  void after_a_cancel_by_hand_a_publish_replaces_none() {
    UUID dataset = dataset();
    UUID first = solved(dataset);
    UUID second = solved(dataset);
    publish(first);
    store.transition(first, Publication.Action.CANCEL, "maria", OffsetDateTime.now(ZoneOffset.UTC));

    assertThat(publish(second).replacedTimetableId()).isNull();
    assertThat(replacedBy(second)).isNull();
  }

  @Test
  void a_refused_publish_stores_no_replaced_timetable() {
    UUID dataset = dataset();
    UUID cancelled = solved(dataset);
    UUID published = solved(dataset);
    publish(cancelled);
    store.transition(
        cancelled, Publication.Action.CANCEL, "maria", OffsetDateTime.now(ZoneOffset.UTC));
    publish(published);
    TimetableRun running = solving(dataset);
    store.create(running);

    for (UUID refused : List.of(cancelled, published, running.id())) {
      assertThatThrownBy(() -> publish(refused)).isInstanceOf(TransitionNotAllowedException.class);
      assertThat(replacedBy(refused)).isNull();
    }
    assertThat(store.find(published).orElseThrow().isPublic()).isTrue();
  }

  private TimetableRun publish(UUID id) {
    return store
        .transition(id, Publication.Action.PUBLISH, "maria", OffsetDateTime.now(ZoneOffset.UTC))
        .orElseThrow();
  }

  private @Nullable UUID replacedBy(UUID id) {
    return store.find(id).orElseThrow().replacedTimetableId();
  }

  private UUID solved(UUID dataset) {
    TimetableRun run = solving(dataset);
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, run.createdAt(), "0hard/0soft", "[]", null);
    return run.id();
  }

  private UUID dataset() {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "runs",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
            List.of());
    datasets.save(info, "{\"teachers\":[]}");
    return info.id();
  }

  private static TimetableRun solving(UUID datasetId) {
    return new TimetableRun(
        UUID.randomUUID(),
        datasetId,
        RunStatus.SOLVING,
        OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
        null,
        60,
        2,
        2,
        null,
        null);
  }
}
