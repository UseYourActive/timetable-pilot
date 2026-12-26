package bg.tuvarna.timetable.export.control;

import java.util.UUID;

/**
 * One output format (ADR 0009, Q003). Every CDI bean that implements it is called when a planning
 * run finishes, so a new format is one new class and no existing class changes.
 */
public interface Exporter {

  /** Short name of the format, stored with the file, for example {@code html}. */
  String format();

  /** The media type the file is served with. */
  String mediaType();

  /** Builds the file of a finished run. */
  String export(UUID timetableId);
}
