package bg.tuvarna.timetable.outbox.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.export.control.CountingExporter;
import bg.tuvarna.timetable.export.control.RejectedFormatExporter;
import bg.tuvarna.timetable.export.control.ServerClient;
import bg.tuvarna.timetable.outbox.boundary.OutboxPoller;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import jakarta.transaction.UserTransaction;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * The export service against a real Postgres: outbox event in, stored files out (ADR 0009). The
 * server's REST API is replaced by the sample sheets captured before the renderer moved.
 */
@QuarkusTest
@Tag("component")
class ExportServiceTest {

  @Inject OutboxPoller poller;
  @Inject OutboxClaimer claimer;
  @Inject CountingExporter counting;
  @Inject EntityManager em;
  @Inject UserTransaction tx;
  @Inject ObjectMapper json;

  @InjectMock @RestClient ServerClient server;

  @BeforeEach
  void sampleServer() throws Exception {
    List<Sheet> sheets = json.readValue(resource("sheets.json"), new TypeReference<>() {});
    TimeGrid grid = json.readValue(resource("time-grid.json"), TimeGrid.class);
    when(server.sheets(org.mockito.ArgumentMatchers.any())).thenReturn(sheets);
    when(server.timeGrid()).thenReturn(grid);
    when(server.settings()).thenReturn(new Settings().termStartDate(LocalDate.of(2026, 9, 28)));
    counting.reset();
    tx.begin();
    em.createNativeQuery("delete from export_file").executeUpdate();
    em.createNativeQuery("delete from calendar_file").executeUpdate();
    em.createNativeQuery("delete from outbox_event").executeUpdate();
    tx.commit();
  }

  @Test
  void a_finished_run_leads_to_a_stored_html_file_equal_to_the_layout_before_the_move()
      throws Exception {
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(storedContent(timetableId, "html"))
        .contains(
            new String(resource("export-before-move.html").readAllBytes(), StandardCharsets.UTF_8));
    assertThat(state(eventId)).isEqualTo("HANDLED");
    assertThat(poller.poll()).isZero();
  }

  @Test
  void an_exporter_that_throws_does_not_stop_the_others() throws Exception {
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    poller.poll();

    // ThrowingExporter failed; the HTML and the counting exporter still stored their files.
    assertThat(storedContent(timetableId, "broken")).isEmpty();
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(storedContent(timetableId, "count")).contains("call 1");
    assertThat(state(eventId)).isEqualTo("HANDLED");
  }

  @Test
  void an_exporter_whose_file_the_database_rejects_does_not_stop_the_others() throws Exception {
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    assertThat(poller.poll()).isEqualTo(1);

    // RejectedFormatExporter's insert failed in Postgres and TransactionalThrowingExporter marked
    // its own transaction rollback-only; neither poisons the claim or the other exporters.
    assertThat(storedContent(timetableId, RejectedFormatExporter.FORMAT.substring(0, 20)))
        .isEmpty();
    assertThat(storedContent(timetableId, "tx-broken")).isEmpty();
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(storedContent(timetableId, "count")).contains("call 1");
    assertThat(state(eventId)).isEqualTo("HANDLED");
    assertThat(poller.poll()).isZero();
  }

  @Test
  void two_workers_and_one_event_create_the_file_once() throws Exception {
    UUID timetableId = UUID.randomUUID();
    pendingEvent(timetableId);
    CountDownLatch start = new CountDownLatch(1);
    Callable<Optional<?>> worker =
        () -> {
          start.await();
          return claimer.handleNext();
        };

    ExecutorService pool = Executors.newFixedThreadPool(2);
    List<Future<Optional<?>>> results = new ArrayList<>();
    try {
      results.add(pool.submit(worker));
      results.add(pool.submit(worker));
      start.countDown();
      int handled = 0;
      for (Future<Optional<?>> result : results) {
        handled += result.get().isPresent() ? 1 : 0;
      }
      assertThat(handled).isEqualTo(1);
    } finally {
      pool.shutdownNow();
    }
    assertThat(counting.calls()).containsExactly(timetableId);
    assertThat(fileCount(timetableId)).isEqualTo(2); // html and count, each once
  }

  @Test
  void a_new_run_of_the_same_timetable_replaces_the_stored_file() throws Exception {
    UUID timetableId = UUID.randomUUID();
    pendingEvent(timetableId);
    poller.poll();
    pendingEvent(timetableId);
    poller.poll();

    assertThat(storedContent(timetableId, "count")).contains("call 2");
    assertThat(fileCount(timetableId)).isEqualTo(2);
  }

  @Test
  void a_finished_run_leads_to_a_calendar_per_group_and_per_teacher() throws Exception {
    UUID timetableId = UUID.randomUUID();
    pendingEvent(timetableId);
    poller.poll();

    List<Object[]> files = calendars(timetableId);
    assertThat(files).anySatisfy(f -> assertThat((String) f[0]).startsWith("group-"));
    assertThat(files).anySatisfy(f -> assertThat((String) f[0]).startsWith("teacher-"));
    for (Object[] file : files) {
      List<List<biweekly.io.ParseWarning>> warnings = new ArrayList<>();
      biweekly.ICalendar ics = biweekly.Biweekly.parse((String) file[1]).warnings(warnings).first();
      assertThat(ics).as((String) file[0]).isNotNull();
      assertThat(warnings).allSatisfy(list -> assertThat(list).isEmpty());
      assertThat(ics.validate(biweekly.ICalVersion.V2_0).isEmpty())
          .as(ics.validate(biweekly.ICalVersion.V2_0).toString())
          .isTrue();
    }
    // the sample's first group has its odd-week Tuesday lecture on the first Tuesday of the term
    String firstGroup =
        bg.tuvarna.timetable.export.control.CalendarExporter.groupKey(
            "Автоматика, информационни и управляващи компютърни системи|1|BULGARIAN|1");
    assertThat(files)
        .filteredOn(f -> firstGroup.equals(f[0]))
        .singleElement()
        .satisfies(f -> assertThat((String) f[1]).contains("DTSTART;TZID=Europe/Sofia:20260929T"));
  }

  @Test
  void a_new_run_keeps_the_calendar_keys_and_replaces_the_files() throws Exception {
    UUID timetableId = UUID.randomUUID();
    pendingEvent(timetableId);
    poller.poll();
    List<String> first = calendars(timetableId).stream().map(f -> (String) f[0]).toList();
    pendingEvent(timetableId);
    poller.poll();

    assertThat(calendars(timetableId).stream().map(f -> (String) f[0]).toList())
        .containsExactlyInAnyOrderElementsOf(first);
  }

  @Test
  void a_failing_calendar_export_leaves_the_html_file() throws Exception {
    when(server.settings()).thenReturn(new Settings());
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);
    poller.poll();

    assertThat(calendars(timetableId)).isEmpty();
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(state(eventId)).isEqualTo("HANDLED");
  }

  @Test
  void events_of_other_types_are_left_alone() throws Exception {
    UUID eventId = UUID.randomUUID();
    tx.begin();
    em.createNativeQuery(
            "insert into outbox_event (id, event_type, timetable_id, created_at, state)"
                + " values (?1, 'something-else', ?2, ?3, 'PENDING')")
        .setParameter(1, eventId)
        .setParameter(2, UUID.randomUUID())
        .setParameter(3, OffsetDateTime.now(ZoneOffset.UTC))
        .executeUpdate();
    tx.commit();

    assertThat(poller.poll()).isZero();
    assertThat(state(eventId)).isEqualTo("PENDING");
  }

  private UUID pendingEvent(UUID timetableId) throws Exception {
    UUID id = UUID.randomUUID();
    tx.begin();
    em.createNativeQuery(
            "insert into outbox_event (id, event_type, timetable_id, created_at, state)"
                + " values (?1, 'planning-finished', ?2, ?3, 'PENDING')")
        .setParameter(1, id)
        .setParameter(2, timetableId)
        .setParameter(3, OffsetDateTime.now(ZoneOffset.UTC))
        .executeUpdate();
    tx.commit();
    return id;
  }

  @Transactional
  Optional<String> storedContent(UUID timetableId, String format) {
    return em.createNativeQuery(
            "select content from export_file where timetable_id = ?1 and format = ?2", String.class)
        .setParameter(1, timetableId)
        .setParameter(2, format)
        .getResultStream()
        .findFirst()
        .map(String.class::cast);
  }

  @Transactional
  @SuppressWarnings("unchecked")
  List<Object[]> calendars(UUID timetableId) {
    return em.createNativeQuery(
            "select calendar_key, content from calendar_file where timetable_id = ?1")
        .setParameter(1, timetableId)
        .getResultList();
  }

  @Transactional
  long fileCount(UUID timetableId) {
    return ((Number)
            em.createNativeQuery("select count(*) from export_file where timetable_id = ?1")
                .setParameter(1, timetableId)
                .getSingleResult())
        .longValue();
  }

  @Transactional
  String state(UUID eventId) {
    return (String)
        em.createNativeQuery("select state from outbox_event where id = ?1")
            .setParameter(1, eventId)
            .getSingleResult();
  }

  private static InputStream resource(String name) {
    return ExportServiceTest.class.getResourceAsStream("/sample/" + name);
  }
}
