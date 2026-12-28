package bg.tuvarna.timetable.session.boundary;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.jboss.logmanager.ExtLogRecord;
import org.jboss.logmanager.formatters.JsonFormatter;
import org.jboss.logmanager.formatters.StructuredFormatter;

/**
 * Collects every log line of the service while installed, twice: as text with stack traces and as
 * the JSON lines the containers write (ticket #314), with the log context and detailed exceptions.
 */
final class LogCapture extends Handler implements AutoCloseable {

  private final List<String> lines = new CopyOnWriteArrayList<>();
  private final List<String> jsonLines = new CopyOnWriteArrayList<>();
  private final JsonFormatter json = new JsonFormatter();
  private final Logger root = Logger.getLogger("");

  LogCapture() {
    json.setPrintDetails(true);
    json.setExceptionOutputType(StructuredFormatter.ExceptionOutputType.DETAILED_AND_FORMATTED);
    setLevel(Level.ALL);
    root.addHandler(this);
  }

  @Override
  public void publish(LogRecord record) {
    String message =
        record instanceof ExtLogRecord ext ? ext.getFormattedMessage() : record.getMessage();
    StringBuilder line = new StringBuilder(record.getLoggerName() + " " + message);
    if (record.getParameters() != null) {
      for (Object parameter : record.getParameters()) {
        line.append(' ').append(parameter);
      }
    }
    if (record.getThrown() != null) {
      StringWriter trace = new StringWriter();
      record.getThrown().printStackTrace(new PrintWriter(trace));
      line.append(' ').append(trace);
    }
    lines.add(line.toString());
    jsonLines.add(json.format(record));
  }

  String text() {
    return String.join("\n", lines);
  }

  /** The same lines as JSON, one object per line. */
  String json() {
    return String.join("", jsonLines);
  }

  int count() {
    return lines.size();
  }

  @Override
  public void flush() {}

  @Override
  public void close() {
    root.removeHandler(this);
  }
}
