package bg.tuvarna.timetable;

import bg.tuvarna.timetable.api.model.Perfokarta;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.api.model.PkCodeText;
import bg.tuvarna.timetable.api.model.PkIdName;
import bg.tuvarna.timetable.api.model.PkKurs;
import bg.tuvarna.timetable.api.model.PkRow;
import bg.tuvarna.timetable.api.model.PkTeacher;
import bg.tuvarna.timetable.api.model.PkTextName;
import bg.tuvarna.timetable.api.model.PkYear;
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

  private static final Path MIGRATIONS = locate("timetable-app/src/main/resources/db/migration");
  private static final Pattern ROOM_ROW =
      Pattern.compile(
          "\\('([^']+)',\\s*'([A-Z_]+)',\\s*(\\d+),\\s*(TRUE|FALSE),\\s*(TRUE|FALSE),\\s*(NULL|'[^']*')\\)");

  private static final Pattern CAPACITY_UPDATE =
      Pattern.compile("GREATEST\\(capacity, (\\d+)\\) WHERE id = '([^']+)'");

  private static final ObjectMapper MAPPER =
      new ObjectMapper()
          .findAndRegisterModules()
          .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

  private Fixtures() {}

  /** One mapper for all tests, which must not change it: looking for its modules takes time. */
  public static ObjectMapper mapper() {
    return MAPPER;
  }

  public static PerfokartaExport sampleExport() {
    try {
      return mapper().readValue(SAMPLE.toFile(), PerfokartaExport.class);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** The perfokartas of the whole university, full-time (data/umo/zimen-export.json). */
  public static PerfokartaExport universityExport() {
    try {
      return mapper()
          .readValue(locate("data/umo/zimen-export.json").toFile(), PerfokartaExport.class);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** The sample with its first teacher added a second time at the end (ticket #542). */
  public static PerfokartaExport sampleWithFirstTeacherTwice() {
    PerfokartaExport export = sampleExport();
    List<PkTeacher> teachers = new ArrayList<>(export.getTeachers());
    teachers.add(sampleExport().getTeachers().getFirst());
    export.setTeachers(teachers);
    return export;
  }

  /** {@link #sampleWithFirstTeacherTwice()} as JSON. */
  public static String sampleWithFirstTeacherTwiceJson() {
    try {
      return mapper().writeValueAsString(sampleWithFirstTeacherTwice());
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** The perfokarta whose first row {@link #correctedSampleJson()} leaves out. */
  public static final String CORRECTED_CARD = "e4b84d46-e473-45e7-a2c5-e0a351464b8f";

  /**
   * The sample after a correction: the first row of one perfokarta, a lab of „Бази от данни“, is
   * gone, so the ids of the later classes of that perfokarta moved on to other classes. The removed
   * class has two twins; the last of the three in the order of the import is not recognised.
   */
  public static String correctedSampleJson() {
    PerfokartaExport export = sampleExport();
    export.getTeachers().stream()
        .flatMap(teacher -> teacher.getYears().stream())
        .flatMap(year -> year.getPerfokartas().stream())
        .filter(card -> CORRECTED_CARD.equals(card.getId()))
        .forEach(card -> card.setRows(card.getRows().subList(1, card.getRows().size())));
    try {
      return mapper().writeValueAsString(export);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /**
   * A one-teacher export in which subgroup 1а of course 1 has 16 full-term labs of 2 hours: 32
   * hours a week, over the R6 limit of 30.
   */
  public static PerfokartaExport overloadedExport() {
    List<PkRow> rows = new ArrayList<>();
    for (int i = 1; i <= 16; i++) {
      rows.add(
          new PkRow()
              .discipline(new PkIdName().id("d" + i).name("Дисциплина " + i))
              .kurs(new PkKurs()._int(1))
              .specialnost(new PkIdName().id("s").name("СИТ"))
              .activity(new PkTextName().name("LAB_UPRAJNENIQ").text("LAB_UPRAJNENIQ"))
              .group("1а")
              .room("")
              .multimediaPC("не")
              .multimediaLaptop("не")
              .unionNumber(0)
              .weeks("1-15")
              .semester(new PkCodeText().code(1).text("ПЪРВИ"))
              .studyForm(new PkCodeText().code(1).text("Редовно")));
    }
    Perfokarta card =
        new Perfokarta()
            .id("pk-overload")
            .semesterType("ZIMEN")
            .language("BULGARIAN")
            .studyForm(new PkCodeText().code(1).text("Редовно"))
            .rows(rows);
    return new PerfokartaExport()
        .teachers(
            List.of(
                new PkTeacher()
                    .teacherId("t-overload")
                    .teacherName("ИВАН ПЕТРОВ ИВАНОВ")
                    .departmentName("Софтуерни и интернет технологии")
                    .years(List.of(new PkYear().year(2026).perfokartas(List.of(card))))));
  }

  /** {@link #overloadedExport()} as JSON. */
  public static String overloadedJson() {
    try {
      return mapper().writeValueAsString(overloadedExport());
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

  /** The rooms seeded by Flyway, read from the migrations themselves (V2, V3, ...). */
  public static List<Room> rooms() {
    try {
      StringBuilder all = new StringBuilder();
      try (var files = Files.list(MIGRATIONS)) {
        for (Path file : files.sorted().toList()) {
          all.append(Files.readString(file, StandardCharsets.UTF_8)).append('\n');
        }
      }
      String sql = all.toString().replace("('114 МФ'", "('114 М'");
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
      Matcher grow = CAPACITY_UPDATE.matcher(sql);
      while (grow.find()) {
        String id = grow.group(2);
        int capacity = Integer.parseInt(grow.group(1));
        rooms.replaceAll(r ->
            r.id().equals(id) && r.capacity() < capacity
                ? new Room(r.id(), r.type(), capacity, r.hasProjector(), r.hasPc(), r.department())
                : r);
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
            ReferenceTables.read(Optional.empty(), "biweekly-disciplines.csv")),
        List.of("Корабоводене"));
  }

  /** A file of the repository, found from the working directory upwards. */
  public static Path locateFile(String relative) {
    return locate(relative);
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
