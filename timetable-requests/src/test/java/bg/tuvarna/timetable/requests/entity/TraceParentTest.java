package bg.tuvarna.timetable.requests.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.opentelemetry.api.OpenTelemetry;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.context.Context;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class TraceParentTest {

  private final InMemorySpanExporter spans = InMemorySpanExporter.create();
  private final Tracer tracer =
      SdkTracerProvider.builder()
          .addSpanProcessor(SimpleSpanProcessor.create(spans))
          .build()
          .get("test");

  @Test
  void aStoredTraceparentContinuesTheTraceInAChildSpan() {
    AtomicReference<String> stored = new AtomicReference<>();
    TraceParent.within(
        tracer,
        Context.root(),
        "publish",
        SpanKind.INTERNAL,
        () -> stored.set(TraceParent.current()));

    String inner =
        TraceParent.within(tracer, stored.get(), "export", SpanKind.CONSUMER, TraceParent::current);

    List<SpanData> finished = spans.getFinishedSpanItems();
    SpanData publish = finished.get(0);
    SpanData export = finished.get(1);
    assertThat(stored.get()).matches("00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}");
    assertThat(stored.get()).hasSizeLessThanOrEqualTo(TraceParent.MAX_LENGTH);
    assertThat(export.getTraceId()).isEqualTo(publish.getTraceId());
    assertThat(export.getParentSpanId()).isEqualTo(publish.getSpanId());
    assertThat(export.getKind()).isEqualTo(SpanKind.CONSUMER);
    assertThat(inner).contains(export.getSpanId());
  }

  @Test
  void withTracingOffThereIsNoTraceparentAndTheStepStillRuns() {
    Tracer off = OpenTelemetry.noop().getTracer("test");

    String inside =
        TraceParent.within(off, (String) null, "export", SpanKind.CONSUMER, TraceParent::current);

    assertThat(inside).isNull();
    assertThat(TraceParent.current()).isNull();
  }

  @Test
  void aMissingOrBrokenTraceparentStartsANewTrace() {
    assertThat(TraceParent.of(TraceParent.parse(null))).isNull();
    assertThat(TraceParent.of(TraceParent.parse("not-a-traceparent"))).isNull();

    TraceParent.within(tracer, "broken", "export", SpanKind.CONSUMER, () -> 1);

    assertThat(spans.getFinishedSpanItems().get(0).getParentSpanContext().isValid()).isFalse();
  }

  @Test
  void aFailureIsRecordedOnTheSpanAndThrownOn() {
    Runnable failing =
        () -> {
          throw new IllegalStateException("export failed");
        };

    assertThatThrownBy(
            () -> TraceParent.within(tracer, Context.root(), "export", SpanKind.CONSUMER, failing))
        .isInstanceOf(IllegalStateException.class);

    SpanData span = spans.getFinishedSpanItems().get(0);
    assertThat(span.getStatus().getStatusCode()).isEqualTo(StatusCode.ERROR);
    assertThat(span.getEvents()).anyMatch(event -> event.getName().equals("exception"));
  }

  @Test
  void aStepOfAnotherThreadRunsInTheContextItWasStartedWith() throws InterruptedException {
    AtomicReference<Context> started = new AtomicReference<>();
    AtomicReference<String> request = new AtomicReference<>();
    TraceParent.within(
        tracer,
        Context.root(),
        "POST /api/timetables",
        SpanKind.SERVER,
        () -> {
          started.set(Context.current());
          request.set(TraceParent.current());
        });
    AtomicReference<String> inSolverThread = new AtomicReference<>();

    Thread solver =
        new Thread(() ->
            TraceParent.within(started.get(), () -> inSolverThread.set(TraceParent.current())));
    solver.start();
    solver.join();

    assertThat(inSolverThread.get()).isEqualTo(request.get()).isNotNull();
    assertThat(TraceParent.current()).isNull();
  }
}
