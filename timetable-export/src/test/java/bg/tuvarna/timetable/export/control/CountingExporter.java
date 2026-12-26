package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * A test format added without touching any other class: records each call and takes a while, so two
 * workers overlap.
 */
@ApplicationScoped
public class CountingExporter implements Exporter {

  private final List<UUID> calls = new CopyOnWriteArrayList<>();

  /** The timetables it was called for, in order. */
  public List<UUID> calls() {
    return List.copyOf(calls);
  }

  /** Forgets earlier calls. */
  public void reset() {
    calls.clear();
  }

  @Override
  public String format() {
    return "count";
  }

  @Override
  public String mediaType() {
    return "text/plain";
  }

  @Override
  public String export(UUID timetableId) {
    calls.add(timetableId);
    try {
      Thread.sleep(300);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
    return "call " + calls.size();
  }
}
