package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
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
  private final List<String> numbers = new CopyOnWriteArrayList<>();
  private final List<SpanContext> spans = new CopyOnWriteArrayList<>();

  /** The request numbers it ran under, in order (ticket #314). */
  public List<String> numbers() {
    return List.copyOf(numbers);
  }

  /** The spans it ran in, in order (ticket #315). */
  public List<SpanContext> spans() {
    return List.copyOf(spans);
  }

  /** The timetables it was called for, in order. */
  public List<UUID> calls() {
    return List.copyOf(calls);
  }

  /** Forgets earlier calls. */
  public void reset() {
    calls.clear();
    numbers.clear();
    spans.clear();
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
    spans.add(Span.current().getSpanContext());
    String number = RequestNumber.current();
    if (number != null) {
      numbers.add(number);
    }
    try {
      Thread.sleep(300);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
    return "call " + calls.size();
  }
}
