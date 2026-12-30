package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** V25 adds the replaced timetable and leaves it empty (#894); tried in a schema of its own. */
@QuarkusTest
@Tag("component")
class ReplacedTimetableMigrationTest {

  private static final String SCHEMA = "before_v25";
  private static final String DATASET = "'00000000-0000-0000-0000-000000000001'";

  @Inject DataSource dataSource;

  @BeforeEach
  void schemaBeforeTheColumn() throws SQLException {
    dropSchema();
    migrateTo("24");
    execute(
        "INSERT INTO before_v25.dataset (id, name, imported_at, source, summary) VALUES ("
            + DATASET
            + ", 'data', now(), '{}', '{}')");
    for (String publication : List.of("CANCELLED", "PUBLISHED", "DRAFT")) {
      execute(
          ("INSERT INTO before_v25.timetable (id, dataset_id, status, created_at,"
                  + " time_limit_seconds, lesson_count, unassigned, publication)"
                  + " VALUES (gen_random_uuid(), %s, 'SOLVED', now(), 30, 0, 0, '%s')")
              .formatted(DATASET, publication));
    }
  }

  @AfterEach
  void dropSchema() throws SQLException {
    execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
  }

  @Test
  void stored_timetables_keep_their_state_and_have_no_replaced_timetable() throws SQLException {
    migrateTo("25");

    assertThat(rows()).containsExactlyInAnyOrder("CANCELLED null", "PUBLISHED null", "DRAFT null");
  }

  @Test
  void a_deleted_timetable_leaves_the_column_empty_again() throws SQLException {
    migrateTo("25");
    execute(
        "UPDATE before_v25.timetable SET replaced_timetable_id ="
            + " (SELECT id FROM before_v25.timetable WHERE publication = 'CANCELLED')"
            + " WHERE publication = 'PUBLISHED'");
    assertThat(rows()).contains("PUBLISHED CANCELLED");

    execute("DELETE FROM before_v25.timetable WHERE publication = 'CANCELLED'");

    assertThat(rows()).containsExactlyInAnyOrder("PUBLISHED null", "DRAFT null");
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

  /** The state of each row and of the timetable it replaced. */
  private List<String> rows() throws SQLException {
    List<String> found = new ArrayList<>();
    try (Connection connection = dataSource.getConnection();
        Statement statement = connection.createStatement();
        ResultSet rows =
            statement.executeQuery(
                "SELECT t.publication, r.publication FROM before_v25.timetable t"
                    + " LEFT JOIN before_v25.timetable r ON r.id = t.replaced_timetable_id")) {
      while (rows.next()) {
        found.add(rows.getString(1) + " " + rows.getString(2));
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
