package bg.tuvarna.timetable.outbox.control;

import static org.assertj.core.api.Assertions.assertThat;

import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.Tracer;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * Without the monitoring profile tracing is off (ticket #315): no span records anything, so nothing
 * is sent and no connection to a collector is tried.
 */
@QuarkusTest
@Tag("component")
class TracingOffTest {

  @Inject Tracer tracer;

  @ConfigProperty(name = "quarkus.otel.sdk.disabled")
  boolean disabled;

  @Test
  void tracing_is_off_by_default() {
    Span span = tracer.spanBuilder("export").startSpan();
    try {
      assertThat(disabled).isTrue();
      assertThat(span.isRecording()).isFalse();
      assertThat(span.getSpanContext().isValid()).isFalse();
    } finally {
      span.end();
    }
  }
}
