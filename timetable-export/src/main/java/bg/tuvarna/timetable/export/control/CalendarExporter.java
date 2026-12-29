package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.export.entity.CalendarFile;
import bg.tuvarna.timetable.export.entity.TeachingCalendar;
import bg.tuvarna.timetable.outbox.entity.PlanningFinished;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.jboss.logging.Logger;

/**
 * Observes {@link PlanningFinished} and stores one iCalendar file per group and per teacher (ticket
 * #40, ADR 0009). Each calendar has a key that is the same in every run (a hash of the sheet's key,
 * or the teacher's id), so the server can serve the newest published file of a key at one address
 * that stays after re-publishing. Runs in its own transaction; a failure is logged, leaves the
 * other exports untouched and is reported to the event, which is tried again later (ticket #541).
 */
@ApplicationScoped
public class CalendarExporter {

  private static final String FORMAT = "ical";
  private static final Logger LOG = Logger.getLogger(CalendarExporter.class);

  private final ServerClient server;
  private final CalendarFileWriter writer;
  private final ExportMetrics metrics;

  public CalendarExporter(
      @RestClient ServerClient server, CalendarFileWriter writer, ExportMetrics metrics) {
    this.server = server;
    this.writer = writer;
    this.metrics = metrics;
  }

  /** Builds and stores the calendars of the finished run. */
  public void onPlanningFinished(@Observes PlanningFinished event) {
    try {
      metrics.record(
          FORMAT,
          () ->
              QuarkusTransaction.requiringNew()
                  .run(() -> writer.replace(event.timetableId(), files(event.timetableId()))));
    } catch (RuntimeException e) {
      LOG.errorf(e, "Calendar export failed for timetable %s", event.timetableId());
      event.failures().add(FORMAT);
    }
  }

  /** The files of one run: groups first, then teachers. */
  List<CalendarFile> files(UUID timetableId) {
    Settings settings = server.settings();
    if (settings == null || settings.getTermStartDate() == null) {
      throw new IllegalStateException("The server has no first teaching day");
    }
    List<Sheet> sheets = server.sheets(timetableId);
    TimeGrid grid = server.timeGrid();
    TeachingCalendar calendar = calendar(settings);
    Instant stamp = Instant.now();

    Map<String, Calendar> groups = new LinkedHashMap<>();
    Map<String, Calendar> teachers = new LinkedHashMap<>();
    for (Sheet sheet : sheets) {
      groups
          .computeIfAbsent(groupKey(sheet.getKey()), key -> new Calendar(groupName(sheet)))
          .add(sheet.getEntries());
      for (SheetEntry entry : sheet.getEntries()) {
        teachers
            .computeIfAbsent(
                "teacher-" + entry.getTeacherId(), key -> new Calendar(entry.getTeacher()))
            .add(List.of(entry));
      }
    }
    List<CalendarFile> files = new ArrayList<>();
    for (Map<String, Calendar> calendars : List.of(groups, teachers)) {
      calendars.forEach((key, cal) ->
          files.add(
              new CalendarFile(
                  timetableId,
                  key,
                  cal.name,
                  CalendarBuilder.build(cal.name, cal.entries(), grid, calendar, stamp))));
    }
    return files;
  }

  /** The first teaching day and the non-teaching days of the academic calendar (F6). */
  static TeachingCalendar calendar(Settings settings) {
    List<LocalDate> holidays = settings.getNonTeachingDates();
    return new TeachingCalendar(
        settings.getTermStartDate(), holidays == null ? Set.of() : Set.copyOf(holidays));
  }

  /** {@code group-} and the first 16 hex digits of the SHA-256 of the sheet's key. */
  public static String groupKey(String sheetKey) {
    try {
      byte[] hash =
          MessageDigest.getInstance("SHA-256").digest(sheetKey.getBytes(StandardCharsets.UTF_8));
      return "group-" + HexFormat.of().formatHex(hash).substring(0, 16);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  static String groupName(Sheet sheet) {
    return sheet.getSpecialtyShort()
        + ", "
        + sheet.getCourse()
        + " курс, група "
        + sheet.getGroup();
  }

  /**
   * The classes of one calendar, each lesson once even when several sheets show it. The sheets of a
   * joined class differ in their weeks when a group's term is shorter; the longest one counts, so
   * the teacher keeps every week of the class.
   */
  private static final class Calendar {
    final String name;
    final Map<String, SheetEntry> byId = new LinkedHashMap<>();

    Calendar(String name) {
      this.name = name;
    }

    void add(List<SheetEntry> entries) {
      for (SheetEntry entry : entries) {
        byId.merge(
            entry.getLessonId() + "|" + entry.getSubgroup(),
            entry,
            (first, other) ->
                CalendarBuilder.weeks(other).size() > CalendarBuilder.weeks(first).size()
                    ? other
                    : first);
      }
    }

    List<SheetEntry> entries() {
      return new ArrayList<>(byId.values());
    }
  }
}
