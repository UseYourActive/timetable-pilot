package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.SqlRecorder;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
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

  @Test
  void listing_and_finding_runs_does_not_select_the_solution() {
    OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
    ExamRun run = ExamRun.started(UUID.randomUUID(), session("Списък").id(), at, 60, 11);
    store.create(run);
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
        .noneMatch(sql -> sql.toLowerCase(Locale.ROOT).contains("solution"));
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
