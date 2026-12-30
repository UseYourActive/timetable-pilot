package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.SqlRecorder;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Lists and lookups of exam runs and sessions leave the large JSONB columns in the database. */
@QuarkusTest
@Tag("component")
class ExamStoreTest {

  @Inject ExamStore store;
  @Inject ExamScheduleService service;
  @Inject ObjectMapper mapper;
  @Inject AgroalDataSource dataSource;

  @Test
  void listing_and_finding_runs_does_not_select_the_json_columns() {
    OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
    ExamRun run = ExamRun.started(UUID.randomUUID(), session("Списък").id(), at, 60, 11);
    store.create(run, "{\"classes\": []}");
    store.finish(run.id(), RunStatus.SOLVED, at, "0hard/-3soft", "[]", null, 2);

    List<String> statements;
    List<ExamRun> listed;
    ExamRun found;
    SqlRecorder.start();
    try {
      listed = store.list();
      found = store.find(run.id()).orElseThrow();
    } finally {
      statements = SqlRecorder.stop();
    }

    assertThat(statements)
        .hasSizeGreaterThanOrEqualTo(2)
        .noneMatch(sql -> sql.toLowerCase(Locale.ROOT).contains("solution"))
        .noneMatch(sql -> sql.toLowerCase(Locale.ROOT).contains("weekly_timetable"));
    assertThat(listed).contains(found);
    assertThat(found)
        .isEqualTo(
            new ExamRun(
                run.id(),
                run.sessionId(),
                RunStatus.SOLVED,
                at,
                at,
                60,
                11,
                2,
                "0hard/-3soft",
                null,
                PublicationState.draft(),
                0));
    assertThat(store.solutionJson(run.id())).contains("[]");
    assertThat(store.weeklyTimetableJson(run.id())).contains("{\"classes\": []}");
  }

  @Test
  void the_source_and_the_moved_exams_are_written_and_read_also_in_lists() {
    ExamRun source = solved();
    ExamRun run =
        ExamRun.started(UUID.randomUUID(), source.sessionId(), source.createdAt(), 60, 11)
            .from(source.id());
    store.create(run, "{}");

    assertThat(store.find(run.id())).contains(run);

    store.finish(run.id(), RunStatus.SOLVED, source.createdAt(), "0hard/-3soft", "[]", null, 0, 4);

    ExamRun found = store.find(run.id()).orElseThrow();
    assertThat(found.sourceId()).isEqualTo(source.id());
    assertThat(found.moved()).isEqualTo(4);
    assertThat(store.list()).contains(found);
    store.transition(run.id(), Publication.Action.PUBLISH, "maria", source.createdAt());
    assertThat(store.find(run.id()).orElseThrow().moved()).isEqualTo(4);
  }

  @Test
  void a_row_from_before_the_migration_has_neither_source_nor_moved_exams() throws SQLException {
    UUID id = UUID.randomUUID();
    try (Connection connection = dataSource.getConnection();
        PreparedStatement insert =
            connection.prepareStatement(
                "insert into exam_schedule (id, session_id, status, created_at,"
                    + " time_limit_seconds, exam_count, unassigned)"
                    + " values (?, ?, 'SOLVED', now(), 60, 11, 0)")) {
      insert.setObject(1, id);
      insert.setObject(2, session("Стара").id());
      insert.executeUpdate();
    }

    ExamRun old = store.find(id).orElseThrow();

    assertThat(old.sourceId()).isNull();
    assertThat(old.moved()).isNull();
    assertThat(store.list()).contains(old);
  }

  @Test
  void a_run_without_a_record_of_its_weekly_timetable_has_none() {
    assertThat(store.weeklyTimetableJson(solved().id())).isEmpty();
    assertThat(store.weeklyTimetableJson(UUID.randomUUID())).isEmpty();
  }

  private ExamRun solved() {
    OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
    ExamRun run = ExamRun.started(UUID.randomUUID(), session("Преместване").id(), at, 60, 11);
    store.create(run);
    store.finish(run.id(), RunStatus.SOLVED, at, "0hard/-3soft", "[]", null, 11);
    return run;
  }

  @Test
  void a_saved_edit_raises_the_version_and_writes_one_event() {
    UUID id = solved().id();

    assertThat(store.saveEdit(id, 0, "-1hard/0soft", "[1]", 10)).contains(1);

    ExamRun saved = store.find(id).orElseThrow();
    assertThat(saved.version()).isEqualTo(1);
    assertThat(saved.score()).isEqualTo("-1hard/0soft");
    assertThat(saved.unassigned()).isEqualTo(10);
    assertThat(store.solutionJson(id)).contains("[1]");
    assertThat(store.eventTypes(id))
        .containsExactly("exam-planning-finished", "exam-planning-finished");
    assertThat(store.saveEdit(UUID.randomUUID(), 0, "0hard/0soft", "[]", 0)).isEmpty();
  }

  @Test
  void a_refused_edit_changes_nothing() {
    UUID id = solved().id();
    ExamRun before = store.find(id).orElseThrow();

    assertThatThrownBy(() -> store.saveEdit(id, 1, "0hard/0soft", "[1]", 0))
        .isInstanceOf(EditConflictException.class);

    assertThat(store.find(id)).contains(before);
    assertThat(store.solutionJson(id)).contains("[]");
    assertThat(store.eventTypes(id)).hasSize(1);
  }

  @Test
  void when_storing_fails_neither_the_edit_nor_the_event_is_there() {
    UUID id = solved().id();
    ExamRun before = store.find(id).orElseThrow();

    // The database refuses a document that is no JSON when the transaction writes the row.
    assertThatThrownBy(() -> store.saveEdit(id, 0, "0hard/0soft", "{broken", 0))
        .isInstanceOf(RuntimeException.class);

    assertThat(store.find(id)).contains(before);
    assertThat(store.solutionJson(id)).contains("[]");
    assertThat(store.eventTypes(id)).hasSize(1);
  }

  @Test
  void listing_sessions_takes_only_the_settings_from_the_document() throws Exception {
    ExamSessionInfo first = session("Първа");
    ExamSessionInfo second = session("Втора");

    List<String> statements;
    List<ExamStore.SessionListing> all;
    List<ExamStore.SessionListing> some;
    SqlRecorder.start();
    try {
      all = store.sessions();
      some = store.sessions(Set.of(first.id(), UUID.randomUUID()));
    } finally {
      statements = SqlRecorder.stop();
    }

    // The column may only appear as the argument that the settings are taken from.
    assertThat(statements)
        .hasSizeGreaterThanOrEqualTo(2)
        .allMatch(sql -> sql.contains("jsonb_extract_path_text("))
        .noneMatch(sql ->
            sql.replaceAll("jsonb_extract_path_text\\(\\w+\\.input,", "")
                .matches("(?s).*\\binput\\b.*"));
    assertThat(all)
        .extracting(ExamStore.SessionListing::id)
        .containsSubsequence(second.id(), first.id());
    assertThat(some)
        .singleElement()
        .satisfies(listed -> {
          assertThat(listed.name()).isEqualTo("Първа");
          assertThat(listed.examCount()).isEqualTo(first.exams());
        });
    assertThat(mapper.readValue(some.getFirst().settingsJson(), ExamSessionInput.Session.class))
        .isEqualTo(ExamSolveFixtures.synthetic().session());
    assertThat(service.sessions())
        .filteredOn(info -> info.id().equals(first.id()))
        .singleElement()
        .usingRecursiveComparison()
        .ignoringFields("importedAt")
        .isEqualTo(first);
  }

  private ExamSessionInfo session(String name) {
    return service.importSession(ExamSolveFixtures.synthetic(), name);
  }
}
