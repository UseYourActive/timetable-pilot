package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** A test format that always fails, next to the real ones. */
@ApplicationScoped
public class ThrowingExporter implements Exporter {

  @Override
  public String format() {
    return "broken";
  }

  @Override
  public String mediaType() {
    return "text/plain";
  }

  @Override
  public String export(UUID timetableId) {
    throw new IllegalStateException("this exporter always fails");
  }
}
