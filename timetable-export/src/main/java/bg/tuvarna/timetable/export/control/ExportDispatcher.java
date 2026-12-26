package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExportFile;
import bg.tuvarna.timetable.outbox.entity.PlanningFinished;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.enterprise.inject.Instance;
import org.jboss.logging.Logger;

/**
 * Observes {@link PlanningFinished} and calls every {@link Exporter} on its own (ADR 0009): one
 * that throws is logged and the others still run and store their files.
 */
@ApplicationScoped
public class ExportDispatcher {

  private static final Logger LOG = Logger.getLogger(ExportDispatcher.class);

  private final Instance<Exporter> exporters;
  private final ExportFileWriter writer;

  public ExportDispatcher(Instance<Exporter> exporters, ExportFileWriter writer) {
    this.exporters = exporters;
    this.writer = writer;
  }

  /** Runs every exporter for the finished run. */
  public void onPlanningFinished(@Observes PlanningFinished event) {
    for (Exporter exporter : exporters) {
      try {
        String content = exporter.export(event.timetableId());
        writer.save(
            new ExportFile(event.timetableId(), exporter.format(), exporter.mediaType(), content));
      } catch (RuntimeException e) {
        LOG.errorf(
            e,
            "Exporter %s failed for timetable %s",
            exporter.getClass().getName(),
            event.timetableId());
      }
    }
  }
}
