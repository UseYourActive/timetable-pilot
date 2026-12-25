package bg.tuvarna.timetable;

import io.quarkus.hibernate.orm.PersistenceUnitExtension;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.hibernate.resource.jdbc.spi.StatementInspector;

/** Records the SQL Hibernate sends while a test has recording on; changes nothing. */
@PersistenceUnitExtension
@ApplicationScoped
public class SqlRecorder implements StatementInspector {

  private static final List<String> STATEMENTS = new CopyOnWriteArrayList<>();
  private static volatile boolean recording;

  @Override
  public String inspect(String sql) {
    if (recording) {
      STATEMENTS.add(sql);
    }
    return sql;
  }

  /** Starts a fresh recording. */
  public static void start() {
    STATEMENTS.clear();
    recording = true;
  }

  /** Stops recording and returns what was sent since {@link #start()}. */
  public static List<String> stop() {
    recording = false;
    return List.copyOf(STATEMENTS);
  }
}
