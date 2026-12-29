package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/**
 * A test format whose file the database rejects: its name is longer than the 20 characters of
 * {@code export_file.format}, so the insert fails in the database, not in Java code. Only while a
 * test turns it on.
 */
@ApplicationScoped
public class RejectedFormatExporter implements Exporter {

  /** Longer than the column allows. */
  public static final String FORMAT = "format-longer-than-twenty";

  private volatile boolean failing;

  /** Turns the rejected name on or off. */
  public void failing(boolean on) {
    failing = on;
  }

  @Override
  public String format() {
    return failing ? FORMAT : "accepted";
  }

  @Override
  public String mediaType() {
    return "text/plain";
  }

  @Override
  public String export(UUID timetableId) {
    return "stored under an accepted name only";
  }
}
