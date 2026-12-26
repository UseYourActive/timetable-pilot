package bg.tuvarna.timetable.students.entity;

import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Reads the list of faculty numbers (ticket #42, format in docs/data-dictionary.md): a UTF-8 CSV
 * with the header {@code faculty_number;specialty;course;language;group}, one student per line. The
 * whole file is refused when any line is wrong; the message names every wrong line.
 */
public final class StudentList {

  public static final String HEADER = "faculty_number;specialty;course;language;group";

  /** Letters and digits only, so a number never holds a name or a separator. */
  private static final Pattern NUMBER = Pattern.compile("[0-9A-Z]{4,20}");

  private static final int MAX_ERRORS = 50;

  private StudentList() {}

  /** The number as stored and looked up: trimmed, upper case; null when it is not a number. */
  public static @org.jspecify.annotations.Nullable String normalize(String number) {
    String n = number.trim().toUpperCase(Locale.ROOT);
    return NUMBER.matcher(n).matches() ? n : null;
  }

  /**
   * The students of a file.
   *
   * @param csv the file
   * @param known the subgroups of the dataset; any other group is refused
   * @throws IllegalArgumentException with the wrong lines, in Bulgarian
   */
  public static List<Student> parse(String csv, Collection<StudentGroup> known) {
    Map<String, StudentGroup> groups = new HashMap<>();
    for (StudentGroup g : known) {
      groups.put(lookupKey(g.specialty(), g.course(), g.language(), g.label()), g);
    }
    String[] lines = csv.replace("﻿", "").split("\\R", -1);
    List<String> errors = new ArrayList<>();
    if (lines.length == 0 || !HEADER.equalsIgnoreCase(lines[0].trim())) {
      throw new IllegalArgumentException("Ред 1: заглавният ред трябва да е " + HEADER);
    }
    Map<String, Integer> seen = new HashMap<>();
    List<Student> students = new ArrayList<>();
    for (int i = 1; i < lines.length; i++) {
      int line = i + 1;
      String text = lines[i];
      if (text.isBlank()) {
        continue;
      }
      String[] cells = text.split(";", -1);
      if (cells.length != 5) {
        errors.add("Ред " + line + ": очакват се 5 полета, разделени с ;");
        continue;
      }
      String number = normalize(cells[0]);
      if (number == null) {
        errors.add("Ред " + line + ": факултетният номер трябва да е от 4 до 20 букви и цифри");
        continue;
      }
      Integer first = seen.putIfAbsent(number, line);
      if (first != null) {
        errors.add(
            "Ред " + line + ": номерът " + number + " се повтаря (вече е на ред " + first + ")");
        continue;
      }
      int course;
      try {
        course = Integer.parseInt(cells[2].trim());
      } catch (NumberFormatException e) {
        errors.add("Ред " + line + ": курсът трябва да е число");
        continue;
      }
      String language = cells[3].isBlank() ? "BULGARIAN" : cells[3].trim().toUpperCase(Locale.ROOT);
      StudentGroup group =
          groups.get(lookupKey(cells[1].trim(), course, language, cells[4].trim()));
      if (group == null) {
        errors.add(
            "Ред "
                + line
                + ": няма подгрупа "
                + cells[4].trim()
                + " на "
                + cells[1].trim()
                + ", "
                + course
                + " курс в импорта");
        continue;
      }
      students.add(new Student(number, group));
    }
    if (!errors.isEmpty()) {
      List<String> shown = errors.size() > MAX_ERRORS ? errors.subList(0, MAX_ERRORS) : errors;
      throw new IllegalArgumentException(
          "Файлът не е приет: "
              + String.join("; ", shown)
              + (errors.size() > shown.size()
                  ? "; и още " + (errors.size() - shown.size()) + " грешни реда"
                  : ""));
    }
    return students;
  }

  private static String lookupKey(String specialty, int course, String language, String label) {
    return specialty + "|" + course + "|" + language + "|" + label.toLowerCase(Locale.ROOT);
  }
}
