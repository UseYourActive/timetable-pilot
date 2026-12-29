package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExportFile;
import bg.tuvarna.timetable.outbox.entity.PlanningFinished;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.enterprise.inject.Instance;
import org.jboss.logging.Logger;

/**
 * Observes {@link PlanningFinished} and calls every {@link Exporter} on its own (ADR 0009). Each
 * exporter builds and stores its file in its own transaction, apart from the claim transaction that
 * holds the event's row lock: one that throws, or whose file the database rejects, is rolled back
 * and logged, and the others still run and store their files. The failure is reported to the event,
 * so the claimer tries it again later (ticket #541); files that were stored are then replaced.
 */
@ApplicationScoped
public class ExportDispatcher {

  private static final Logger LOG = Logger.getLogger(ExportDispatcher.class);

  private final Instance<Exporter> exporters;
  private final ExportFileWriter writer;
  private final ExportMetrics metrics;

  public ExportDispatcher(
      Instance<Exporter> exporters, ExportFileWriter writer, ExportMetrics metrics) {
    this.exporters = exporters;
    this.writer = writer;
    this.metrics = metrics;
  }

  /** Runs every exporter for the finished run. */
  public void onPlanningFinished(@Observes PlanningFinished event) {
    for (Exporter exporter : exporters) {
      try {
        metrics.record(
            exporter.format(),
            () -> QuarkusTransaction.requiringNew().run(() -> export(exporter, event)));
      } catch (RuntimeException e) {
        LOG.errorf(
            e,
            "Exporter %s failed for timetable %s",
            exporter.getClass().getName(),
            event.timetableId());
        event.failures().add(exporter.format());
      }
    }
  }

  private void export(Exporter exporter, PlanningFinished event) {
    String content = exporter.export(event.timetableId());
    writer.save(
        new ExportFile(event.timetableId(), exporter.format(), exporter.mediaType(), content));
  }
}
