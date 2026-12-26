package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/**
 * A test format whose file the database rejects: its name is longer than the 20 characters of
 * {@code export_file.format}, so the insert fails in the database, not in Java code.
 */
@ApplicationScoped
public class RejectedFormatExporter implements Exporter {

  /** Longer than the column allows. */
  public static final String FORMAT = "format-longer-than-twenty";

  @Override
  public String format() {
    return FORMAT;
  }

  @Override
  public String mediaType() {
    return "text/plain";
  }

  @Override
  public String export(UUID timetableId) {
    return "never stored";
  }
}
