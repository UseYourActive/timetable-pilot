package bg.tuvarna.timetable;

import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.ReferenceTables;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Shared test data: the real sample export and the seeded room catalog. */
public final class Fixtures {

  /** The sample perfokarta export (data/ai-sit.json). */
  public static final Path SAMPLE = locate("data/ai-sit.json");

  private static final Path ROOM_SEED =
      locate("timetable-app/src/main/resources/db/migration/V2__room_catalog.sql");
  private static final Pattern ROOM_ROW =
      Pattern.compile(
          "\\('([^']+)',\\s*'([A-Z_]+)',\\s*(\\d+),\\s*(TRUE|FALSE),\\s*(TRUE|FALSE),\\s*(NULL|'[^']*')\\)");

  private Fixtures() {}

  public static ObjectMapper mapper() {
    return new ObjectMapper()
        .findAndRegisterModules()
        .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
  }

  public static PerfokartaExport sampleExport() {
    try {
      return mapper().readValue(SAMPLE.toFile(), PerfokartaExport.class);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  public static String sampleJson() {
    try {
      return Files.readString(SAMPLE, StandardCharsets.UTF_8);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** The rooms seeded by Flyway, read from the migration itself. */
  public static List<Room> rooms() {
    try {
      String sql = Files.readString(ROOM_SEED, StandardCharsets.UTF_8);
      List<Room> rooms = new ArrayList<>();
      Matcher m = ROOM_ROW.matcher(sql);
      while (m.find()) {
        String department = m.group(6).equals("NULL") ? null : m.group(6).replace("'", "");
        rooms.add(
            new Room(
                m.group(1),
                RoomType.valueOf(m.group(2)),
                Integer.parseInt(m.group(3)),
                Boolean.parseBoolean(m.group(4).toLowerCase()),
                Boolean.parseBoolean(m.group(5).toLowerCase()),
                department));
      }
      return rooms;
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** The settings of application.properties, with the bundled reference tables. */
  public static ImportSettings settings() {
    return new ImportSettings(
        15,
        List.of(
            "Корабоводене",
            "Управление на транспорта и опазване чистотата на водните пътища",
            "Корабостроене",
            "Корабни машини и механизми"),
        10,
        4,
        10,
        ReferenceTables.specialties(ReferenceTables.read(Optional.empty(), "specialties.csv")),
        ReferenceTables.biweekly(
            ReferenceTables.read(Optional.empty(), "biweekly-disciplines.csv")));
  }

  private static Path locate(String relative) {
    Path here = Path.of("").toAbsolutePath();
    for (Path dir = here; dir != null; dir = dir.getParent()) {
      Path candidate = dir.resolve(relative);
      if (Files.exists(candidate)) {
        return candidate;
      }
    }
    throw new IllegalStateException("Cannot find " + relative + " from " + here);
  }
}
