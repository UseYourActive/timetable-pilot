package bg.tuvarna.timetable.outbox.control;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;

import bg.tuvarna.timetable.api.model.ExamKind;
import bg.tuvarna.timetable.api.model.ExamScheduleStatus;
import bg.tuvarna.timetable.api.model.ExamSessionSummary;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.export.control.CountingExporter;
import bg.tuvarna.timetable.export.control.ExamCalendarExporter;
import bg.tuvarna.timetable.export.control.RejectedFormatExporter;
import bg.tuvarna.timetable.export.control.ServerClient;
import bg.tuvarna.timetable.export.control.ThrowingExporter;
import bg.tuvarna.timetable.export.control.TransactionalThrowingExporter;
import bg.tuvarna.timetable.outbox.boundary.OutboxPoller;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import jakarta.transaction.UserTransaction;
import jakarta.ws.rs.ProcessingException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.jboss.logmanager.ExtLogRecord;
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
  @Inject ThrowingExporter throwing;
  @Inject TransactionalThrowingExporter transactionalThrowing;
  @Inject RejectedFormatExporter rejected;
  @Inject RetryPolicy retries;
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
    throwing.failTimes(0);
    transactionalThrowing.failing(false);
    rejected.failing(false);
    tx.begin();
    em.createNativeQuery("delete from export_file").executeUpdate();
    em.createNativeQuery("delete from calendar_file").executeUpdate();
    em.createNativeQuery("delete from exam_calendar_file").executeUpdate();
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

  /** Q003: CountingExporter is only in src/test, and no class of src/main names it. */
  @Test
  void a_new_format_is_called_and_stored_without_changing_another_class() throws Exception {
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(counting.calls()).containsExactly(timetableId);
    assertThat(storedContent(timetableId, counting.format())).contains("call 1");
    assertThat(storedContent(timetableId, "html"))
        .contains(
            new String(resource("export-before-move.html").readAllBytes(), StandardCharsets.UTF_8));
    assertThat(state(eventId)).isEqualTo("HANDLED");
  }

  @Test
  void the_export_logs_under_the_request_number_of_the_outbox_event() throws Exception {
    throwing.failAlways();
    UUID timetableId = UUID.randomUUID();
    pendingEvent(timetableId, "planning-run-0042");
    List<ExtLogRecord> lines = new CopyOnWriteArrayList<>();
    Handler capture =
        new Handler() {
          @Override
          public void publish(LogRecord record) {
            if (record instanceof ExtLogRecord ext
                && ext.getLoggerName().startsWith("bg.tuvarna")) {
              // The log context is read lazily; keep the one of the logging thread.
              ext.copyMdc();
              lines.add(ext);
            }
          }

          @Override
          public void flush() {}

          @Override
          public void close() {}
        };
    Logger root = Logger.getLogger("");
    root.addHandler(capture);
    try {
      assertThat(poller.poll()).isEqualTo(1);
    } finally {
      root.removeHandler(capture);
    }

    assertThat(lines)
        .extracting(ExtLogRecord::getFormattedMessage)
        .anyMatch(line -> line.startsWith("Export of timetable " + timetableId + " started"))
        .anyMatch(line -> line.startsWith("Export of timetable " + timetableId + " finished"))
        .anyMatch(line -> line.startsWith("Exporter " + ThrowingExporter.class.getName()));
    assertThat(lines)
        .allSatisfy(line ->
            assertThat(line.getMdc(RequestNumber.MDC_KEY))
                .as(line.getFormattedMessage())
                .isEqualTo("planning-run-0042"));
    assertThat(counting.numbers()).containsExactly("planning-run-0042");
    assertThat(RequestNumber.current()).as("the poller's thread forgets the number").isNull();
  }

  @Test
  void an_event_without_a_number_is_exported_under_a_new_one() throws Exception {
    pendingEvent(UUID.randomUUID());

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(counting.numbers()).hasSize(1);
    assertThat(counting.numbers().get(0)).hasSize(36);
  }

  @Test
  void an_exporter_that_throws_does_not_stop_the_others() throws Exception {
    throwing.failAlways();
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    poller.poll();

    // ThrowingExporter failed; the HTML and the counting exporter still stored their files.
    assertThat(storedContent(timetableId, "broken")).isEmpty();
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(storedContent(timetableId, "count")).contains("call 1");
    assertWaitsAfter(eventId, 1);
  }

  @Test
  void an_exporter_whose_file_the_database_rejects_does_not_stop_the_others() throws Exception {
    rejected.failing(true);
    transactionalThrowing.failing(true);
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
    assertWaitsAfter(eventId, 1);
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
  void the_event_of_a_marked_class_replaces_the_calendars_with_a_cancelled_event()
      throws Exception {
    UUID timetableId = UUID.randomUUID();
    pendingEvent(timetableId);
    assertThat(poller.poll()).isEqualTo(1);
    assertThat(calendars(timetableId))
        .isNotEmpty()
        .noneMatch(file -> ((String) file[1]).contains("STATUS:CANCELLED"));

    List<Sheet> marked = json.readValue(resource("sheets.json"), new TypeReference<>() {});
    SheetEntry entry =
        marked.stream()
            .flatMap(sheet -> sheet.getEntries().stream())
            .filter(e -> e.getDate() == null)
            .findFirst()
            .orElseThrow();
    // The term of this test starts on Monday 28 September 2026.
    LocalDate date =
        LocalDate.of(2026, 9, 28)
            .plusWeeks(firstWeek(entry) - 1L)
            .with(DayOfWeek.valueOf(entry.getDay()));
    marked.stream()
        .flatMap(sheet -> sheet.getEntries().stream())
        .filter(e -> e.getLessonId().equals(entry.getLessonId()))
        .forEach(e -> e.setCancelledDates(List.of(date)));
    when(server.sheets(timetableId)).thenReturn(marked);
    pendingEvent(timetableId);
    assertThat(poller.poll()).isEqualTo(1);

    assertThat(calendars(timetableId))
        .filteredOn(file -> file[0].equals("teacher-" + entry.getTeacherId()))
        .singleElement()
        .satisfies(
            file -> assertThat((String) file[1]).contains("STATUS:CANCELLED", "SUMMARY:ОТПАДА: "));
  }

  @Test
  void a_failing_calendar_export_leaves_the_html_file() throws Exception {
    when(server.settings()).thenReturn(new Settings());
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);
    poller.poll();

    assertThat(calendars(timetableId)).isEmpty();
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertWaitsAfter(eventId, 1);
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

  // ---------------------------------------------------------------- new tries (#541)

  @Test
  void a_server_that_answers_at_the_second_try_leads_to_all_files() throws Exception {
    ProcessingException down = new ProcessingException("server down");
    List<Sheet> sheets = server.sheets(UUID.randomUUID());
    Settings settings = server.settings();
    doThrow(down).when(server).sheets(any());
    doThrow(down).when(server).settings();
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    assertThat(poller.poll()).isEqualTo(1);
    assertThat(storedContent(timetableId, "html")).isEmpty();
    assertThat(calendars(timetableId)).isEmpty();
    assertWaitsAfter(eventId, 1);
    assertThat(poller.poll()).as("not before the wait is over").isZero();

    doReturn(sheets).when(server).sheets(any());
    doReturn(settings).when(server).settings();
    makeDue(eventId);
    assertThat(poller.poll()).isEqualTo(1);
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(calendars(timetableId)).isNotEmpty();
    assertThat(state(eventId)).isEqualTo("HANDLED");
    assertThat(tries(eventId)).isEqualTo(2);
  }

  @Test
  void an_exam_schedule_is_exported_at_the_second_try() throws Exception {
    UUID scheduleId = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    List<ScheduledExam> exams = server.scheduledExams(scheduleId);
    doThrow(new ProcessingException("server down")).when(server).scheduledExams(scheduleId);
    UUID eventId = pendingExamEvent(scheduleId);
    poller.poll();
    assertWaitsAfter(eventId, 1);

    doReturn(exams).when(server).scheduledExams(scheduleId);
    makeDue(eventId);
    poller.poll();

    assertThat(examCalendars(scheduleId)).hasSize(4);
    assertThat(state(eventId)).isEqualTo("HANDLED");
  }

  @Test
  void a_newer_event_is_exported_while_an_older_one_waits() throws Exception {
    throwing.failTimes(1);
    UUID older = pendingEvent(UUID.randomUUID(), OffsetDateTime.now(ZoneOffset.UTC).minusHours(1));
    poller.poll();
    UUID newerTimetable = UUID.randomUUID();
    UUID newer = pendingEvent(newerTimetable);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(state(newer)).isEqualTo("HANDLED");
    assertThat(storedContent(newerTimetable, "html")).isPresent();
    assertWaitsAfter(older, 1);
  }

  @Test
  void an_exporter_that_always_fails_leaves_the_other_files_and_its_event_is_given_up()
      throws Exception {
    throwing.failAlways();
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    for (int tries = 1; tries < retries.maxTries(); tries++) {
      assertThat(poller.poll()).isEqualTo(1);
      assertWaitsAfter(eventId, tries);
      makeDue(eventId);
    }
    assertThat(poller.poll()).isEqualTo(1);

    assertThat(state(eventId)).isEqualTo("GIVEN_UP");
    assertThat(tries(eventId)).isEqualTo(retries.maxTries()).isEqualTo(10);
    assertThat(storedContent(timetableId, "broken")).isEmpty();
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(storedContent(timetableId, "count")).isPresent();
    assertThat(calendars(timetableId)).isNotEmpty();
    assertThat(poller.poll()).as("never tried again").isZero();
    assertThat(claimer.oldestWaiting()).as("no longer waiting").isEmpty();
  }

  @Test
  void two_workers_never_handle_the_same_try_together() throws Exception {
    throwing.failTimes(1);
    UUID timetableId = UUID.randomUUID();
    UUID eventId = pendingEvent(timetableId);

    assertThat(triesOfTwoWorkers()).isEqualTo(1);
    assertWaitsAfter(eventId, 1);
    assertThat(counting.calls()).containsExactly(timetableId);

    makeDue(eventId);
    assertThat(triesOfTwoWorkers()).isEqualTo(1);
    assertThat(state(eventId)).isEqualTo("HANDLED");
    assertThat(tries(eventId)).isEqualTo(2);
    assertThat(counting.calls()).containsExactly(timetableId, timetableId);
  }

  @Test
  void the_event_of_a_move_waits_for_the_export_that_is_running() throws Exception {
    List<Sheet> sheets = server.sheets(UUID.randomUUID());
    CountDownLatch running = new CountDownLatch(1);
    CountDownLatch moved = new CountDownLatch(1);
    UUID timetableId = UUID.randomUUID();
    when(server.sheets(timetableId))
        .thenAnswer(call -> {
          running.countDown();
          assertThat(moved.await(30, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
          return sheets;
        });
    UUID first = pendingEvent(timetableId);
    ExecutorService pool = Executors.newSingleThreadExecutor();
    try {
      Future<Optional<Record>> export = pool.submit(() -> claimer.handleNext());
      assertThat(running.await(30, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      UUID move = pendingEvent(timetableId);
      UUID other = pendingEvent(UUID.randomUUID());

      assertThat(poller.poll()).as("only the other timetable").isEqualTo(1);
      assertThat(state(other)).isEqualTo("HANDLED");
      assertThat(state(move)).isEqualTo("PENDING");

      moved.countDown();
      assertThat(export.get()).isPresent();
      assertThat(state(first)).isEqualTo("HANDLED");
      assertThat(poller.poll()).isEqualTo(1);
      assertThat(state(move)).isEqualTo("HANDLED");
    } finally {
      moved.countDown();
      pool.shutdownNow();
    }
  }

  @Test
  void the_event_of_a_move_does_not_wait_for_an_older_one_between_two_tries() throws Exception {
    throwing.failTimes(1);
    UUID timetableId = UUID.randomUUID();
    UUID older = pendingEvent(timetableId, OffsetDateTime.now(ZoneOffset.UTC).minusHours(1));
    poller.poll();
    assertWaitsAfter(older, 1);
    UUID move = pendingEvent(timetableId);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(state(move)).isEqualTo("HANDLED");
    assertWaitsAfter(older, 1);
  }

  @Test
  void the_event_of_an_exam_move_waits_for_the_export_of_its_schedule_that_is_running()
      throws Exception {
    UUID sessionId = UUID.randomUUID();
    UUID scheduleId = examServer(UUID.randomUUID(), sessionId, ExamKind.REGULAR);
    UUID otherId = examServer(UUID.randomUUID(), sessionId, ExamKind.REGULAR);
    List<ScheduledExam> exams = server.scheduledExams(scheduleId);
    CountDownLatch running = new CountDownLatch(1);
    CountDownLatch moved = new CountDownLatch(1);
    when(server.scheduledExams(scheduleId))
        .thenAnswer(call -> {
          running.countDown();
          assertThat(moved.await(30, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
          return exams;
        });
    UUID first = pendingExamEvent(scheduleId);
    ExecutorService pool = Executors.newSingleThreadExecutor();
    try {
      Future<Optional<Record>> export = pool.submit(() -> claimer.handleNext());
      assertThat(running.await(30, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      UUID move = pendingExamEvent(scheduleId);
      UUID other = pendingExamEvent(otherId);

      assertThat(poller.poll()).as("only the other schedule").isEqualTo(1);
      assertThat(state(other)).isEqualTo("HANDLED");
      assertThat(state(move)).isEqualTo("PENDING");

      moved.countDown();
      assertThat(export.get()).isPresent();
      assertThat(state(first)).isEqualTo("HANDLED");
      assertThat(poller.poll()).isEqualTo(1);
      assertThat(state(move)).isEqualTo("HANDLED");
    } finally {
      moved.countDown();
      pool.shutdownNow();
    }
  }

  @Test
  void the_event_of_an_exam_move_does_not_wait_for_an_older_one_between_two_tries()
      throws Exception {
    UUID scheduleId = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    List<ScheduledExam> exams = server.scheduledExams(scheduleId);
    when(server.scheduledExams(scheduleId))
        .thenThrow(new IllegalStateException("server down"))
        .thenReturn(exams);
    UUID older = pendingExamEvent(scheduleId);
    poller.poll();
    assertWaitsAfter(older, 1);
    UUID move = pendingExamEvent(scheduleId);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(state(move)).isEqualTo("HANDLED");
    assertWaitsAfter(older, 1);
  }

  /** Lets two workers look for an event at the same moment; how many of them found one. */
  private int triesOfTwoWorkers() throws Exception {
    CountDownLatch start = new CountDownLatch(1);
    Callable<Optional<?>> worker =
        () -> {
          start.await();
          return claimer.handleNext();
        };
    ExecutorService pool = Executors.newFixedThreadPool(2);
    try {
      Future<Optional<?>> one = pool.submit(worker);
      Future<Optional<?>> two = pool.submit(worker);
      start.countDown();
      return (one.get().isPresent() ? 1 : 0) + (two.get().isPresent() ? 1 : 0);
    } finally {
      pool.shutdownNow();
    }
  }

  /** The event has failed that often and waits as long as the policy says. */
  private void assertWaitsAfter(UUID eventId, int tries) {
    assertThat(state(eventId)).isEqualTo("PENDING");
    assertThat(tries(eventId)).isEqualTo(tries);
    double wait = retries.waitAfter(tries).orElseThrow().toSeconds();
    assertThat(secondsToNextTry(eventId)).isBetween(wait - 5, wait);
  }

  @Transactional
  int tries(UUID eventId) {
    return ((Number)
            em.createNativeQuery("select tries from outbox_event where id = ?1")
                .setParameter(1, eventId)
                .getSingleResult())
        .intValue();
  }

  @Transactional
  double secondsToNextTry(UUID eventId) {
    return ((Number)
            em.createNativeQuery(
                    "select extract(epoch from next_try_at - now()) from outbox_event where id = ?1")
                .setParameter(1, eventId)
                .getSingleResult())
        .doubleValue();
  }

  /** Ends the wait of an event. */
  private void makeDue(UUID eventId) throws Exception {
    tx.begin();
    em.createNativeQuery("update outbox_event set next_try_at = now() where id = ?1")
        .setParameter(1, eventId)
        .executeUpdate();
    tx.commit();
  }

  // ---------------------------------------------------------------- exam schedules (#258)

  static final String GROUP_A = "СИТ 2к. 1а";
  static final String GROUP_B = "СИТ 2к. 1б";
  static final String IVANOV = "доц. д-р Иван Иванов";
  static final String PETROVA = "гл. ас. Мария Петрова";

  /** A session of the given kind with three exams: a shared sitting, a single one, an unplaced. */
  private UUID examServer(UUID scheduleId, UUID sessionId, ExamKind kind) {
    when(server.examSchedule(scheduleId))
        .thenReturn(new ExamScheduleStatus().id(scheduleId).sessionId(sessionId));
    List<ExamSessionSummary> sessions = new ArrayList<>();
    sessions.add(
        new ExamSessionSummary()
            .id(UUID.randomUUID())
            .kind(ExamKind.REGULAR)
            .studyForm(ExamSessionSummary.StudyFormEnum.PART_TIME));
    sessions.add(
        new ExamSessionSummary()
            .id(sessionId)
            .kind(kind)
            .studyForm(ExamSessionSummary.StudyFormEnum.FULL_TIME));
    when(server.examSessions()).thenReturn(sessions);
    when(server.scheduledExams(scheduleId))
        .thenReturn(
            List.of(
                exam("shared", List.of(IVANOV, PETROVA), List.of(GROUP_A, GROUP_B))
                    .date(LocalDate.of(2027, 1, 20))
                    .start("09:00")
                    .room("Е-401"),
                exam("single", List.of(IVANOV), List.of(GROUP_A))
                    .date(LocalDate.of(2027, 1, 25))
                    .start("13:00")
                    .room("Е-402"),
                exam("unplaced", List.of("проф. Неразпределен"), List.of("СИТ 3к. 2а"))));
    return scheduleId;
  }

  private static ScheduledExam exam(String id, List<String> examiners, List<String> groups) {
    return new ScheduledExam()
        .id(id)
        .discipline("Дисциплина " + id)
        .kind(ExamKind.REGULAR)
        .examiners(examiners)
        .groups(groups)
        .students(30)
        .durationHours(3);
  }

  private static String groupKey(ExamKind kind, String group) {
    return ExamCalendarExporter.key("exam-group-", kind, "FULL_TIME", group);
  }

  private static String teacherKey(ExamKind kind, String examiner) {
    return ExamCalendarExporter.key("exam-teacher-", kind, "FULL_TIME", examiner);
  }

  @Test
  void a_solved_exam_schedule_leads_to_a_calendar_per_group_and_per_examiner() throws Exception {
    UUID sessionId = UUID.randomUUID();
    UUID scheduleId = examServer(UUID.randomUUID(), sessionId, ExamKind.REGULAR);
    UUID eventId = pendingExamEvent(scheduleId);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(state(eventId)).isEqualTo("HANDLED");
    assertThat(poller.poll()).isZero();
    Map<String, String> files = examCalendars(scheduleId);
    assertThat(files.keySet())
        .containsExactlyInAnyOrder(
            groupKey(ExamKind.REGULAR, GROUP_A),
            groupKey(ExamKind.REGULAR, GROUP_B),
            teacherKey(ExamKind.REGULAR, IVANOV),
            teacherKey(ExamKind.REGULAR, PETROVA));
    assertThat(examCalendarNames(scheduleId))
        .containsExactlyInAnyOrder(
            GROUP_A + ", изпити", GROUP_B + ", изпити", IVANOV + ", изпити", PETROVA + ", изпити");
    // the weekly exporters did not run for the exam event
    assertThat(counting.calls()).isEmpty();
    assertThat(calendars(scheduleId)).isEmpty();
    for (String ics : files.values()) {
      List<List<biweekly.io.ParseWarning>> warnings = new ArrayList<>();
      biweekly.ICalendar parsed = biweekly.Biweekly.parse(ics).warnings(warnings).first();
      assertThat(parsed).isNotNull();
      assertThat(warnings).allSatisfy(list -> assertThat(list).isEmpty());
      assertThat(parsed.validate(biweekly.ICalVersion.V2_0).isEmpty()).isTrue();
      assertThat(ics).doesNotContain("unplaced");
    }
    String groupA = files.get(groupKey(ExamKind.REGULAR, GROUP_A));
    assertThat(groupA)
        .contains("DTSTART;TZID=Europe/Sofia:20270120T090000")
        .contains("DTEND;TZID=Europe/Sofia:20270120T120000")
        .contains("UID:exam/" + sessionId + "/shared@timetable.tu-varna.bg")
        .contains("UID:exam/" + sessionId + "/single@timetable.tu-varna.bg");
  }

  @Test
  void a_shared_sitting_is_in_both_groups_and_both_examiners_files_once_each() throws Exception {
    UUID sessionId = UUID.randomUUID();
    UUID scheduleId = examServer(UUID.randomUUID(), sessionId, ExamKind.REGULAR);
    pendingExamEvent(scheduleId);
    poller.poll();

    Map<String, String> files = examCalendars(scheduleId);
    String sharedUid = "UID:exam/" + sessionId + "/shared@";
    for (String key :
        List.of(
            groupKey(ExamKind.REGULAR, GROUP_A),
            groupKey(ExamKind.REGULAR, GROUP_B),
            teacherKey(ExamKind.REGULAR, IVANOV),
            teacherKey(ExamKind.REGULAR, PETROVA))) {
      assertThat(occurrences(files.get(key), sharedUid)).as(key).isEqualTo(1);
    }
    assertThat(occurrences(files.get(groupKey(ExamKind.REGULAR, GROUP_B)), "BEGIN:VEVENT"))
        .isEqualTo(1);
    assertThat(occurrences(files.get(teacherKey(ExamKind.REGULAR, IVANOV)), "BEGIN:VEVENT"))
        .isEqualTo(2);
  }

  @Test
  void a_second_run_of_the_same_session_keeps_the_keys_and_the_uids() throws Exception {
    UUID sessionId = UUID.randomUUID();
    UUID first = examServer(UUID.randomUUID(), sessionId, ExamKind.REGULAR);
    UUID second = examServer(UUID.randomUUID(), sessionId, ExamKind.REGULAR);
    pendingExamEvent(first);
    poller.poll();
    pendingExamEvent(second);
    poller.poll();

    Map<String, String> one = examCalendars(first);
    Map<String, String> two = examCalendars(second);
    assertThat(two.keySet()).isEqualTo(one.keySet()).hasSize(4);
    for (String key : one.keySet()) {
      assertThat(uids(two.get(key))).isEqualTo(uids(one.get(key))).isNotEmpty();
    }
  }

  @Test
  void a_regular_and_a_resit_session_of_the_same_group_have_different_keys() throws Exception {
    UUID regular = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    pendingExamEvent(regular);
    poller.poll();
    UUID resit = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.RESIT);
    pendingExamEvent(resit);
    poller.poll();

    assertThat(examCalendars(regular)).containsKey(groupKey(ExamKind.REGULAR, GROUP_A));
    assertThat(examCalendars(resit)).containsKey(groupKey(ExamKind.RESIT, GROUP_A));
    assertThat(groupKey(ExamKind.RESIT, GROUP_A)).isNotEqualTo(groupKey(ExamKind.REGULAR, GROUP_A));
    assertThat(examCalendars(regular).keySet())
        .doesNotContainAnyElementsOf(examCalendars(resit).keySet());
    assertThat(examCalendarNames(resit)).contains(GROUP_A + ", изпити (поправителна сесия)");
  }

  @Test
  void a_failing_server_call_writes_no_exam_calendar_and_the_event_waits() throws Exception {
    UUID scheduleId = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    when(server.scheduledExams(scheduleId))
        .thenThrow(new jakarta.ws.rs.ProcessingException("server down"));
    UUID eventId = pendingExamEvent(scheduleId);

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(examCalendars(scheduleId)).isEmpty();
    assertWaitsAfter(eventId, 1);
  }

  @Test
  void a_schedule_whose_session_the_server_does_not_list_writes_no_exam_calendar()
      throws Exception {
    UUID scheduleId = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    when(server.examSessions()).thenReturn(List.of());
    UUID eventId = pendingExamEvent(scheduleId);

    poller.poll();

    assertThat(examCalendars(scheduleId)).isEmpty();
    assertWaitsAfter(eventId, 1);
  }

  @Test
  void two_workers_and_one_exam_event_write_the_files_once() throws Exception {
    UUID scheduleId = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    UUID eventId = pendingExamEvent(scheduleId);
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
    org.mockito.Mockito.verify(server, org.mockito.Mockito.times(1)).scheduledExams(scheduleId);
    assertThat(examCalendars(scheduleId)).hasSize(4);
    assertThat(state(eventId)).isEqualTo("HANDLED");
  }

  @Test
  void a_weekly_and_an_exam_event_are_each_handled_by_their_own_exporters() throws Exception {
    UUID timetableId = UUID.randomUUID();
    UUID weekly = pendingEvent(timetableId);
    UUID scheduleId = examServer(UUID.randomUUID(), UUID.randomUUID(), ExamKind.REGULAR);
    UUID exam = pendingExamEvent(scheduleId);

    assertThat(poller.poll()).isEqualTo(2);

    assertThat(state(weekly)).isEqualTo("HANDLED");
    assertThat(state(exam)).isEqualTo("HANDLED");
    assertThat(counting.calls()).containsExactly(timetableId);
    assertThat(storedContent(timetableId, "html")).isPresent();
    assertThat(calendars(timetableId)).isNotEmpty();
    assertThat(examCalendars(scheduleId)).hasSize(4);
    assertThat(examCalendars(timetableId)).isEmpty();
  }

  private UUID pendingExamEvent(UUID examScheduleId) throws Exception {
    UUID id = UUID.randomUUID();
    tx.begin();
    em.createNativeQuery(
            "insert into outbox_event (id, event_type, exam_schedule_id, created_at, state)"
                + " values (?1, 'exam-planning-finished', ?2, ?3, 'PENDING')")
        .setParameter(1, id)
        .setParameter(2, examScheduleId)
        .setParameter(3, OffsetDateTime.now(ZoneOffset.UTC))
        .executeUpdate();
    tx.commit();
    return id;
  }

  @Transactional
  @SuppressWarnings("unchecked")
  Map<String, String> examCalendars(UUID examScheduleId) {
    List<Object[]> rows =
        em.createNativeQuery(
                "select calendar_key, content from exam_calendar_file where exam_schedule_id = ?1")
            .setParameter(1, examScheduleId)
            .getResultList();
    Map<String, String> files = new TreeMap<>();
    for (Object[] row : rows) {
      assertThat(files.put((String) row[0], (String) row[1])).as("one row per key").isNull();
    }
    return files;
  }

  @Transactional
  @SuppressWarnings("unchecked")
  List<String> examCalendarNames(UUID examScheduleId) {
    return em.createNativeQuery("select name from exam_calendar_file where exam_schedule_id = ?1")
        .setParameter(1, examScheduleId)
        .getResultList();
  }

  private static Set<String> uids(String ics) {
    Set<String> uids = new TreeSet<>();
    for (String line : ics.split("\\R")) {
      if (line.startsWith("UID:")) {
        uids.add(line);
      }
    }
    return uids;
  }

  private static int occurrences(String text, String part) {
    int count = 0;
    for (int at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
      count++;
    }
    return count;
  }

  @Test
  void the_metrics_show_the_duration_and_the_failures_of_the_exports() throws Exception {
    throwing.failAlways();
    String before = metrics();
    pendingEvent(UUID.randomUUID());

    poller.poll();

    String after = metrics();
    String html = "timetable_export_duration_seconds_count{format=\"html\",outcome=\"succeeded\"}";
    String broken = "timetable_export_failures_total{format=\"broken\"}";
    String brokenTime =
        "timetable_export_duration_seconds_count{format=\"broken\",outcome=\"failed\"}";
    String ical = "timetable_export_duration_seconds_count{format=\"ical\",outcome=\"succeeded\"}";
    assertThat(value(after, html) - value(before, html)).isEqualTo(1);
    assertThat(value(after, ical) - value(before, ical)).isEqualTo(1);
    assertThat(value(after, broken) - value(before, broken)).isEqualTo(1);
    assertThat(value(after, brokenTime) - value(before, brokenTime)).isEqualTo(1);
    java.util.regex.Matcher labels =
        java.util.regex.Pattern.compile(
                "^timetable_\\w+\\{([^}]*)}", java.util.regex.Pattern.MULTILINE)
            .matcher(after);
    while (labels.find()) {
      for (String pair : labels.group(1).split(",")) {
        assertThat(pair.substring(0, pair.indexOf('='))).isIn("format", "outcome");
      }
    }
  }

  @Test
  void the_metrics_show_the_age_of_the_oldest_waiting_event() throws Exception {
    pendingEvent(UUID.randomUUID(), OffsetDateTime.now(ZoneOffset.UTC).minusHours(1));

    poller.poll();

    String oldest = "timetable_export_oldest_waiting_seconds";
    assertThat(value(metrics(), oldest)).isBetween(3600.0, 3700.0);
    poller.poll();
    assertThat(value(metrics(), oldest)).isZero();
  }

  private static String metrics() {
    return given().get("/q/metrics").then().statusCode(200).extract().asString();
  }

  /** The value of a line of the Prometheus text, 0 when it is not there yet. */
  private static double value(String text, String series) {
    for (String line : text.split("\n")) {
      if (line.startsWith(series + " ")) {
        // An exemplar of the current trace may follow the value: "value # {span_id=..} ..".
        return Double.parseDouble(line.substring(series.length() + 1).split(" # ")[0].trim());
      }
    }
    return 0;
  }

  private UUID pendingEvent(UUID timetableId) throws Exception {
    return pendingEvent(timetableId, OffsetDateTime.now(ZoneOffset.UTC), null);
  }

  private UUID pendingEvent(UUID timetableId, String requestNumber) throws Exception {
    return pendingEvent(timetableId, OffsetDateTime.now(ZoneOffset.UTC), requestNumber);
  }

  private UUID pendingEvent(UUID timetableId, OffsetDateTime createdAt) throws Exception {
    return pendingEvent(timetableId, createdAt, null);
  }

  private UUID pendingEvent(UUID timetableId, OffsetDateTime createdAt, String requestNumber)
      throws Exception {
    UUID id = UUID.randomUUID();
    tx.begin();
    em.createNativeQuery(
            "insert into outbox_event (id, event_type, timetable_id, created_at, state, request_id)"
                + " values (?1, 'planning-finished', ?2, ?3, 'PENDING', ?4)")
        .setParameter(1, id)
        .setParameter(2, timetableId)
        .setParameter(3, createdAt)
        .setParameter(4, requestNumber)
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

  private static int firstWeek(SheetEntry entry) {
    return entry.getWeekNumbers() == null || entry.getWeekNumbers().isEmpty()
        ? ("EVEN".equals(entry.getParity().name()) ? 2 : 1)
        : entry.getWeekNumbers().getFirst();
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
            em.createNativeQuery(
                    "select count(*) from export_file where timetable_id = ?1"
                        + " and format in ('html', 'count')")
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
