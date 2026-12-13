package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import java.io.File;
import java.util.HashMap;
import java.util.Map;

/**
 * Manual check (not a test): which subgroups and teachers have more hours in some week than the
 * rules allow (subgroups: 5 days x 6 hours; teachers: the week's grid). Usage: WeeklyLoadCheck
 * export.json
 */
final class WeeklyLoadCheck {
  private WeeklyLoadCheck() {}

  public static void main(String[] args) throws Exception {
    var export = Fixtures.mapper().readValue(new File(args[0]), PerfokartaExport.class);
    var result = new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
    Map<StudentGroup, int[]> groups = new HashMap<>();
    Map<Teacher, int[]> teachers = new HashMap<>();
    for (LessonSpec s : result.lessons()) {
      for (int week : s.weeks().weeks()) {
        for (StudentGroup g : s.groups()) {
          groups.computeIfAbsent(g, k -> new int[31])[week] += s.hours();
        }
        teachers.computeIfAbsent(s.teacher(), k -> new int[31])[week] += s.hours();
      }
    }
    int limit = 5 * DayLoad.MAX_HOURS_PER_DAY;
    groups.forEach((g, w) -> {
      int peak = java.util.Arrays.stream(w).max().orElse(0);
      if (peak > limit) {
        System.out.println("GROUP over " + limit + "h: " + g + " peak " + peak + "h");
      }
    });
    teachers.forEach((t, w) -> {
      int peak = java.util.Arrays.stream(w).max().orElse(0);
      if (peak > 50) {
        System.out.println("TEACHER over 50h: " + t.name() + " peak " + peak + "h");
      }
    });
  }
}
