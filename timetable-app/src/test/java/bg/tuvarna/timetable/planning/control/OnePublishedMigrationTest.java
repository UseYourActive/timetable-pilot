package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/**
 * V20 allows one published row per dataset and per exam session, and repairs a database that holds
 * more (#537); tried in a schema of its own. The score column names the rows.
 */
@QuarkusTest
@Tag("component")
class OnePublishedMigrationTest {

  private static final String SCHEMA = "before_v20";

  /** The two tables with a publication, and what each may have one published row of. */
  enum Runs {
    TIMETABLE("timetable", "dataset_id", "lesson_count", "timetable_one_published_idx"),
    EXAM_SCHEDULE("exam_schedule", "session_id", "exam_count", "exam_schedule_one_published_idx");

    final String table;
    final String parent;
    final String count;
    final String index;

    Runs(String table, String parent, String count, String index) {
      this.table = SCHEMA + "." + table;
      this.parent = parent;
      this.count = count;
      this.index = index;
    }
  }

  @Inject DataSource dataSource;

  @BeforeEach
  void schemaBeforeTheRule() throws SQLException {
    dropSchema();
    migrateTo("19");
    for (int id = 1; id <= 2; id++) {
      execute(
          "INSERT INTO before_v20.dataset (id, name, imported_at, source, summary) VALUES ("
              + uuid(id)
              + ", 'data', now(), '{}', '{}')");
      execute(
          "INSERT INTO before_v20.exam_session (id, name, imported_at, exam_count, input) VALUES ("
              + uuid(id)
              + ", 'session', now(), 0, '{}')");
    }
  }

  @AfterEach
  void dropSchema() throws SQLException {
    execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
  }

  @ParameterizedTest
  @EnumSource(Runs.class)
  void of_several_published_rows_the_newest_stays(Runs runs) throws SQLException {
    insert(runs, 1, "newest", "PUBLISHED", "'2026-12-03T10:00Z'", "'maria'");
    insert(runs, 1, "oldest", "PUBLISHED", "'2026-12-01T10:00Z'", "'ivan'");
    insert(runs, 1, "middle", "PUBLISHED", "'2026-12-02T10:00Z'", "'petar'");
    insert(runs, 1, "draft", "DRAFT", "NULL", "NULL");
    insert(runs, 2, "alone", "PUBLISHED", "'2026-11-01T10:00Z'", "'ivan'");

    migrateTo("20");

    assertThat(rows(runs))
        .containsOnly(
            Map.entry("newest", "PUBLISHED by maria"),
            Map.entry("oldest", "CANCELLED by ivan, cancelled by maria at 2026-12-03 10:00"),
            Map.entry("middle", "CANCELLED by petar, cancelled by maria at 2026-12-03 10:00"),
            Map.entry("draft", "DRAFT"),
            Map.entry("alone", "PUBLISHED by ivan"));
  }

  @ParameterizedTest
  @EnumSource(Runs.class)
  void of_two_rows_published_at_the_same_time_one_stays(Runs runs) throws SQLException {
    insert(runs, 1, "one", "PUBLISHED", "'2026-12-01T10:00Z'", "'maria'");
    insert(runs, 1, "other", "PUBLISHED", "'2026-12-01T10:00Z'", "'maria'");

    migrateTo("20");

    assertThat(rows(runs).values())
        .containsExactlyInAnyOrder(
            "PUBLISHED by maria", "CANCELLED by maria, cancelled by maria at 2026-12-01 10:00");
  }

  @ParameterizedTest
  @EnumSource(Runs.class)
  void the_database_refuses_a_second_published_row(Runs runs) throws SQLException {
    migrateTo("20");
    insert(runs, 1, "first", "PUBLISHED", "now()", "'maria'");

    assertThatThrownBy(() -> insert(runs, 1, "second", "PUBLISHED", "now()", "'ivan'"))
        .isInstanceOf(SQLException.class)
        .hasMessageContaining(runs.index);
    assertThatCode(
            () -> {
              insert(runs, 1, "draft", "DRAFT", "NULL", "NULL");
              insert(runs, 1, "cancelled", "CANCELLED", "now()", "'ivan'");
              insert(runs, 1, "cancelled too", "CANCELLED", "now()", "'ivan'");
              insert(runs, 2, "other data", "PUBLISHED", "now()", "'ivan'");
            })
        .doesNotThrowAnyException();
  }

  /** The schema the server itself uses has the rule too, not only the copy above. */
  @Test
  void the_schema_of_the_server_has_both_indexes() throws SQLException {
    try (Connection connection = dataSource.getConnection();
        Statement statement = connection.createStatement();
        ResultSet found =
            statement.executeQuery(
                "SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN"
                    + " ('timetable_one_published_idx', 'exam_schedule_one_published_idx')")) {
      assertThat(found.next()).isTrue();
      assertThat(found.getInt(1)).isEqualTo(2);
    }
  }

  private void migrateTo(String version) {
    Flyway.configure()
        .dataSource(dataSource)
        .locations("classpath:db/migration")
        .schemas(SCHEMA)
        .target(version)
        .load()
        .migrate();
  }

  private void insert(Runs runs, int parent, String name, String publication, String at, String by)
      throws SQLException {
    execute(
        ("INSERT INTO %s (id, %s, status, created_at, time_limit_seconds, %s, unassigned, score,"
                + " publication, published_at, published_by) VALUES (gen_random_uuid(), %s,"
                + " 'SOLVED', now(), 30, 0, 0, '%s', '%s', %s, %s)")
            .formatted(
                runs.table, runs.parent, runs.count, uuid(parent), name, publication, at, by));
  }

  private static String uuid(int number) {
    return "'00000000-0000-0000-0000-00000000000" + number + "'";
  }

  /** What each row says about its publication, by name. */
  private Map<String, String> rows(Runs runs) throws SQLException {
    Map<String, String> found = new LinkedHashMap<>();
    try (Connection connection = dataSource.getConnection();
        Statement statement = connection.createStatement();
        ResultSet rows =
            statement.executeQuery(
                "SELECT score, concat(publication, ' by ' || published_by, ', cancelled by ' ||"
                    + " cancelled_by, ' at ' || to_char(cancelled_at AT TIME ZONE 'UTC',"
                    + " 'YYYY-MM-DD HH24:MI')) FROM "
                    + runs.table)) {
      while (rows.next()) {
        found.put(rows.getString(1), rows.getString(2));
      }
    }
    return found;
  }

  private void execute(String sql) throws SQLException {
    try (Connection connection = dataSource.getConnection();
        Statement statement = connection.createStatement()) {
      statement.execute(sql);
    }
  }
}
