package bg.tuvarna.timetable.export.control;

import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

/** A test format next to the real ones that fails as often as a test asks for; at first never. */
@ApplicationScoped
public class ThrowingExporter implements Exporter {

  private final AtomicInteger failuresLeft = new AtomicInteger();

  /** Lets the next calls fail; 0 stops it. */
  public void failTimes(int times) {
    failuresLeft.set(times);
  }

  /** Lets every call fail. */
  public void failAlways() {
    failTimes(Integer.MAX_VALUE);
  }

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
    if (failuresLeft.getAndUpdate(left -> Math.max(0, left - 1)) > 0) {
      throw new IllegalStateException("this exporter fails");
    }
    return "recovered";
  }
}
