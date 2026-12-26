package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import java.io.File;
import java.util.List;

/**
 * Manual check (not a test): prints the impossible input of an export that the import also reports
 * as warnings: subgroups over 5 days x 6 hours in some week (R6) and classes with no fitting room
 * (R12). Usage: WeeklyLoadCheck export.json
 */
final class WeeklyLoadCheck {
  private WeeklyLoadCheck() {}

  public static void main(String[] args) throws Exception {
    var export = Fixtures.mapper().readValue(new File(args[0]), PerfokartaExport.class);
    var result = new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
    long start = System.nanoTime();
    List<FeasibilityFinding> findings = Feasibility.check(result.lessons(), Fixtures.rooms());
    long millis = (System.nanoTime() - start) / 1_000_000;
    findings.forEach(f -> System.out.println(f.message()));
    System.out.printf(
        "%d lessons: %d R6, %d R12 findings in %d ms%n",
        result.lessons().size(),
        findings.stream().filter(f -> f.rule().equals("R6")).count(),
        findings.stream().filter(f -> f.rule().equals("R12")).count(),
        millis);
  }
}
