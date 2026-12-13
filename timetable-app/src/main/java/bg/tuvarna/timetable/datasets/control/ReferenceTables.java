package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.datasets.entity.BiweeklyRule;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.LessonType;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Reads the semicolon-separated reference tables shipped as resources ({@code specialties.csv},
 * {@code biweekly-disciplines.csv}) or given as files. Lines starting with '#' and the header line
 * are skipped.
 */
public final class ReferenceTables {

  private ReferenceTables() {}

  /** The text of a file when a path is given, otherwise of the classpath resource. */
  public static String read(Optional<String> path, String resource) {
    try {
      if (path.isPresent() && !path.get().isBlank()) {
        return Files.readString(Path.of(path.get()), StandardCharsets.UTF_8);
      }
      try (InputStream in = ReferenceTables.class.getClassLoader().getResourceAsStream(resource)) {
        if (in == null) {
          throw new IllegalStateException("Missing resource " + resource);
        }
        return new String(in.readAllBytes(), StandardCharsets.UTF_8);
      }
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** Rows of name;code;stream;englishStream. */
  public static List<SpecialtyInfo> specialties(String csv) {
    List<SpecialtyInfo> out = new ArrayList<>();
    for (String[] f : rows(csv, 2)) {
      out.add(new SpecialtyInfo(f[0], f[1], field(f, 2), field(f, 3)));
    }
    return out;
  }

  /** Rows of specialty;course;discipline;type[;evidence]. */
  public static List<BiweeklyRule> biweekly(String csv) {
    List<BiweeklyRule> out = new ArrayList<>();
    for (String[] f : rows(csv, 4)) {
      try {
        out.add(
            new BiweeklyRule(
                f[0], Integer.parseInt(f[1].trim()), f[2], LessonType.valueOf(f[3].trim())));
      } catch (IllegalArgumentException e) {
        throw new IllegalArgumentException("Bad every-other-week rule: " + String.join(";", f), e);
      }
    }
    return out;
  }

  private static List<String[]> rows(String csv, int minFields) {
    List<String[]> rows = new ArrayList<>();
    boolean header = true;
    for (String line : csv.lines().toList()) {
      String trimmed = line.strip();
      if (trimmed.isEmpty() || trimmed.startsWith("#")) {
        continue;
      }
      if (header) {
        header = false;
        continue;
      }
      String[] fields = trimmed.split(";", -1);
      if (fields.length < minFields) {
        throw new IllegalArgumentException("Too few fields: " + trimmed);
      }
      for (int i = 0; i < fields.length; i++) {
        fields[i] = fields[i].strip();
      }
      rows.add(fields);
    }
    return rows;
  }

  private static String field(String[] fields, int index) {
    return index < fields.length ? fields[index] : "";
  }
}
