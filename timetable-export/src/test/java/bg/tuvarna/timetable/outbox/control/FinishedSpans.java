package bg.tuvarna.timetable.outbox.control;

import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import jakarta.enterprise.inject.Produces;
import jakarta.inject.Singleton;

/**
 * Keeps the spans the service would send (ticket #315). Quarkus hands every finished span to each
 * {@code SpanExporter} bean, so the tests see what Tempo would get.
 */
public class FinishedSpans {

  @Produces
  @Singleton
  InMemorySpanExporter finishedSpans() {
    return InMemorySpanExporter.create();
  }
}
