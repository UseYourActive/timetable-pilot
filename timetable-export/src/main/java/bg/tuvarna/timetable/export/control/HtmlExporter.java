package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.render.control.HtmlRenderer;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;
import org.eclipse.microprofile.rest.client.inject.RestClient;

/** The HTML export in the official layout (F12), rendered by the shared renderer. */
@ApplicationScoped
public class HtmlExporter implements Exporter {

  /** Format name of the stored file; the server's export endpoint serves it. */
  public static final String FORMAT = "html";

  private final ServerClient server;

  public HtmlExporter(@RestClient ServerClient server) {
    this.server = server;
  }

  @Override
  public String format() {
    return FORMAT;
  }

  @Override
  public String mediaType() {
    return "text/html;charset=UTF-8";
  }

  @Override
  public String export(UUID timetableId) {
    return HtmlRenderer.render(server.sheets(timetableId), server.timeGrid());
  }
}
