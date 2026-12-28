package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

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
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** V18 counts the unplaced classes of the runs stored before it; tried in a schema of its own. */
@QuarkusTest
@Tag("component")
class UnassignedMigrationTest {

  private static final String SCHEMA = "before_v18";

  @Inject DataSource dataSource;

  @AfterEach
  void dropSchema() throws SQLException {
    execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
  }

  @Test
  void runs_from_before_the_column_get_the_right_number() throws SQLException {
    migrateTo("17");
    execute(
        "INSERT INTO before_v18.dataset (id, name, imported_at, source, summary)"
            + " VALUES (gen_random_uuid(), 'old', now(), '{}', '{}')");
    insert("complete", "SOLVED", 2, "'[{\"lessonId\":\"a\"},{\"lessonId\":\"b\"}]'");
    insert("stopped early", "SOLVED", 5, "'[{\"lessonId\":\"a\"},{\"lessonId\":\"b\"}]'");
    insert("stopped at once", "SOLVED", 3, "'[]'");
    insert("more placed than counted", "SOLVED", 0, "'[{\"lessonId\":\"a\"}]'");
    insert("failed", "FAILED", 4, "NULL");

    migrateTo("18");

    assertThat(unassigned())
        .containsOnly(
            Map.entry("complete", 0),
            Map.entry("stopped early", 3),
            Map.entry("stopped at once", 3),
            Map.entry("more placed than counted", 0),
            Map.entry("failed", 4));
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

  /** A run named by its score column, which the migration does not read. */
  private void insert(String name, String status, int lessons, String solution)
      throws SQLException {
    execute(
        "INSERT INTO before_v18.timetable"
            + " (id, dataset_id, status, created_at, time_limit_seconds, lesson_count, score,"
            + " solution) SELECT gen_random_uuid(), id, '"
            + status
            + "', now(), 30, "
            + lessons
            + ", '"
            + name
            + "', "
            + solution
            + " FROM before_v18.dataset");
  }

  private Map<String, Integer> unassigned() throws SQLException {
    Map<String, Integer> found = new LinkedHashMap<>();
    try (Connection connection = dataSource.getConnection();
        Statement statement = connection.createStatement();
        ResultSet rows =
            statement.executeQuery("SELECT score, unassigned FROM before_v18.timetable")) {
      while (rows.next()) {
        found.put(rows.getString(1), rows.getInt(2));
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
