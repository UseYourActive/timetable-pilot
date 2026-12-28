package bg.tuvarna.timetable.outbox.control;

import static org.assertj.core.api.Assertions.assertThat;

import io.opentelemetry.api.OpenTelemetry;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.util.concurrent.TimeUnit;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * Without the monitoring profile tracing is off (ticket #315): the SDK has no exporter, so no span
 * leaves the service and no connection to a collector is tried. Quarkus still gives the bare SDK,
 * so a span gets ids that the log lines may carry.
 */
@QuarkusTest
@Tag("component")
class TracingOffTest {

  @Inject Tracer tracer;
  @Inject InMemorySpanExporter finished;
  @Inject OpenTelemetry openTelemetry;

  @ConfigProperty(name = "quarkus.otel.sdk.disabled")
  boolean disabled;

  @Test
  void tracing_is_off_by_default() {
    finished.reset();
    Span span = tracer.spanBuilder("export").startSpan();
    span.end();
    if (openTelemetry instanceof OpenTelemetrySdk sdk) {
      sdk.getSdkTracerProvider().forceFlush().join(5, TimeUnit.SECONDS);
    }

    assertThat(disabled).isTrue();
    assertThat(finished.getFinishedSpanItems()).as("spans sent anywhere").isEmpty();
  }
}
