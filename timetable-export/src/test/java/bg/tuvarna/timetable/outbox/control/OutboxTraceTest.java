package bg.tuvarna.timetable.outbox.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.export.control.CountingExporter;
import bg.tuvarna.timetable.outbox.boundary.OutboxPoller;
import io.opentelemetry.api.trace.SpanContext;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.UserTransaction;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * With tracing on (ticket #315), the export continues the trace stored with the outbox event: one
 * trace holds the planning run, its event and the export.
 */
@QuarkusTest
@TestProfile(OutboxTraceTest.TracingOn.class)
@Tag("component")
class OutboxTraceTest {

  /**
   * Tracing as the monitoring profile turns it on; the spans go only to {@link FinishedSpans}, not
   * over OTLP.
   */
  public static class TracingOn implements QuarkusTestProfile {
    @Override
    public Map<String, String> getConfigOverrides() {
      return Map.of(
          "quarkus.otel.sdk.disabled", "false", "quarkus.otel.exporter.otlp.enabled", "false");
    }
  }

  private static final String TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";
  private static final String PLANNING_SPAN = "00f067aa0ba902b7";

  @Inject OutboxPoller poller;
  @Inject CountingExporter counting;
  @Inject EntityManager em;
  @Inject UserTransaction tx;
  @Inject InMemorySpanExporter finished;

  @BeforeEach
  void empty() throws Exception {
    counting.reset();
    finished.reset();
    tx.begin();
    em.createNativeQuery("delete from outbox_event").executeUpdate();
    tx.commit();
  }

  @Test
  void the_export_continues_the_trace_of_the_outbox_event() throws Exception {
    pendingEvent("00-" + TRACE_ID + "-" + PLANNING_SPAN + "-01");

    assertThat(poller.poll()).isEqualTo(1);

    assertThat(counting.spans()).hasSize(1);
    SpanContext export = counting.spans().get(0);
    assertThat(export.getTraceId()).isEqualTo(TRACE_ID);
    assertThat(export.getSpanId()).as("a span of its own").isNotEqualTo(PLANNING_SPAN);
    assertThat(export.isSampled()).isTrue();
    SpanData sent = sentSpan("export planning-finished");
    assertThat(sent.getTraceId()).isEqualTo(TRACE_ID);
    assertThat(sent.getParentSpanId()).as("child of the planning span").isEqualTo(PLANNING_SPAN);
    assertThat(sent.getKind()).isEqualTo(SpanKind.CONSUMER);
  }

  /** The finished span of that name; spans may reach the exporter in a batch, a little later. */
  private SpanData sentSpan(String name) throws InterruptedException {
    long until = System.nanoTime() + 10_000_000_000L;
    while (System.nanoTime() < until) {
      for (SpanData span : finished.getFinishedSpanItems()) {
        if (span.getName().equals(name)) {
          return span;
        }
      }
      Thread.sleep(50);
    }
    throw new AssertionError("no span " + name + " in " + finished.getFinishedSpanItems());
  }

  @Test
  void an_event_without_a_trace_is_exported_in_a_new_one() throws Exception {
    pendingEvent(null);

    assertThat(poller.poll()).isEqualTo(1);

    SpanContext export = counting.spans().get(0);
    assertThat(export.isValid()).isTrue();
    assertThat(export.getTraceId()).isNotEqualTo(TRACE_ID);
  }

  private void pendingEvent(String traceParent) throws Exception {
    tx.begin();
    em.createNativeQuery(
            "insert into outbox_event (id, event_type, timetable_id, created_at, state,"
                + " trace_parent) values (?1, 'planning-finished', ?2, ?3, 'PENDING', ?4)")
        .setParameter(1, UUID.randomUUID())
        .setParameter(2, UUID.randomUUID())
        .setParameter(3, OffsetDateTime.now(ZoneOffset.UTC))
        .setParameter(4, traceParent)
        .executeUpdate();
    tx.commit();
  }
}
