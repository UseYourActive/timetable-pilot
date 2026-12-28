// The iCalendar file of one group, written by the CalendarBuilder of the export service, for the calendar figure of
// section 4.4 of the thesis (#115). The agent workspace runs no export service, so tools/thesis/screens.mjs fetches
// the sheets, the time grid and the settings of the published timetable from the server and runs this file with the
// classpath of timetable-export (target/classes and its dependencies):
//
//   java -cp <classpath> tools/thesis/GroupCalendar.java <sheets.json> <time-grid.json> <settings.json> <sheet-key> <out.ics>
//
// It groups the sheet entries the way CalendarExporter does (each lesson and subgroup once) and names the calendar
// like it, so the file equals the one the service would store for the group.
import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.export.control.CalendarBuilder;
import bg.tuvarna.timetable.export.entity.TeachingCalendar;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class GroupCalendar {
  public static void main(String[] args) throws Exception {
    ObjectMapper json =
        new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    List<Sheet> sheets =
        List.of(json.readValue(new File(args[0]), Sheet[].class));
    TimeGrid grid = json.readValue(new File(args[1]), TimeGrid.class);
    Settings settings = json.readValue(new File(args[2]), Settings.class);
    Sheet sheet =
        sheets.stream()
            .filter(s -> s.getKey().equals(args[3]))
            .findFirst()
            .orElseThrow(() -> new IllegalArgumentException("no sheet " + args[3]));
    Map<String, SheetEntry> once = new LinkedHashMap<>();
    for (Sheet other : sheets) {
      if (other.getKey().equals(sheet.getKey())) {
        other.getEntries().forEach(e -> once.putIfAbsent(e.getLessonId() + "|" + e.getSubgroup(), e));
      }
    }
    String name = sheet.getSpecialtyShort() + ", " + sheet.getCourse() + " курс, група " + sheet.getGroup();
    TeachingCalendar calendar =
        new TeachingCalendar(
            settings.getTermStartDate(),
            settings.getNonTeachingDates() == null ? Set.of() : Set.copyOf(settings.getNonTeachingDates()));
    String ics = CalendarBuilder.build(name, List.copyOf(once.values()), grid, calendar, Instant.now());
    Files.writeString(Path.of(args[4]), ics);
    System.out.println(name + ": " + once.size() + " classes");
  }
}
