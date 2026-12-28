package bg.tuvarna.timetable.students.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.students.entity.StudentList;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.TreeSet;

/**
 * Writes the made-up students of the example on the server (#353, question D1) from the groups of
 * the sample, always with the same result: {@code SampleStudents [file]}, by default {@code
 * data/synthetic/students.csv}. {@code SampleStudentsTest} fails when the file is not its output.
 *
 * <p>Every weekly subgroup of {@code data/ai-sit.json}, sorted, gets {@link #PER_SUBGROUP} students
 * numbered {@code 9921} followed by four digits from 0001 on. No name or other data is written:
 * only the five fields of the format.
 */
public final class SampleStudents {

  /** The prefix of every made-up number; no real faculty number of TU Varna starts with it. */
  public static final String PREFIX = "9921";

  static final int PER_SUBGROUP = 2;

  /** The committed file. */
  public static final Path FILE = Fixtures.SAMPLE.resolveSibling("synthetic/students.csv");

  private SampleStudents() {}

  /** The file for the sample, line by line. */
  public static String csv() {
    TreeSet<StudentGroup> groups = new TreeSet<>();
    new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
        .assemble(Fixtures.sampleExport())
        .lessons()
        .forEach(l -> groups.addAll(l.groups()));
    StringBuilder out = new StringBuilder(StudentList.HEADER).append('\n');
    int next = 1;
    for (StudentGroup g : groups) {
      for (int i = 0; i < PER_SUBGROUP; i++) {
        out.append(PREFIX)
            .append(String.format("%04d", next++))
            .append(';')
            .append(g.specialty())
            .append(';')
            .append(g.course())
            .append(';')
            .append(g.language())
            .append(';')
            .append(g.label())
            .append('\n');
      }
    }
    return out.toString();
  }

  public static void main(String[] args) throws IOException {
    Path target = args.length > 0 ? Path.of(args[0]) : FILE;
    Files.writeString(target, csv(), StandardCharsets.UTF_8);
    System.out.println("wrote " + target);
  }
}
