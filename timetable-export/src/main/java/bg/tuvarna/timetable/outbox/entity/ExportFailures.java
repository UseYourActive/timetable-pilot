package bg.tuvarna.timetable.outbox.entity;

import java.util.ArrayList;
import java.util.List;

/**
 * Collects which formats failed in one try of an event (ticket #541). The exporters add to it
 * instead of throwing, so the others still run; the claimer reads it when all have run.
 */
public final class ExportFailures {

  private final List<String> formats = new ArrayList<>();

  /** Reports that the export of a format failed. */
  public void add(String format) {
    formats.add(format);
  }

  /** The formats that failed, in the order they ran; empty when all succeeded. */
  public List<String> formats() {
    return List.copyOf(formats);
  }
}
