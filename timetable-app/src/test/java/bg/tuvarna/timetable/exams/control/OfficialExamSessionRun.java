package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;

/**
 * Manual benchmark (not a test): {@code java ... OfficialExamSessionRun [seconds]
 * [synthetic|regular|resit|part-time]}. Solves an exam session and prints score, time, broken rules
 * and the shortest gaps.
 */
final class OfficialExamSessionRun {
  private OfficialExamSessionRun() {}

  public static void main(String[] args) {
    int seconds = args.length > 0 ? Integer.parseInt(args[0]) : 60;
    String which = args.length > 1 ? args[1] : "regular";
    ExamSessionInput input =
        switch (which) {
          case "synthetic" -> ExamSolveFixtures.synthetic();
          case "resit" -> OfficialExams.fullTimeResit(ExamSolveFixtures.official());
          case "part-time" -> OfficialExams.partTime(ExamSolveFixtures.official());
          default -> OfficialExams.fullTimeRegular(ExamSolveFixtures.official());
        };
    ExamService service = ExamSolveFixtures.service();
    long start = System.nanoTime();
    ExamSchedule solved = service.solve(input, Fixtures.rooms(), Duration.ofSeconds(seconds));
    long millis = (System.nanoTime() - start) / 1_000_000;
    List<Exam> exams = solved.getExams();
    System.out.println(
        which
            + ": "
            + exams.size()
            + " exams, SCORE "
            + solved.getScore()
            + " in "
            + millis
            + " ms, unplaced "
            + exams.stream().filter(e -> e.getSlot() == null || e.getRoom() == null).count());
    service
        .explain(solved)
        .forEach(v ->
            System.out.println(
                v.rule().id() + " " + v.score() + " x" + v.matches() + " " + v.examples()));
    int[] gaps = new int[8];
    for (int i = 0; i < exams.size(); i++) {
      for (int j = i + 1; j < exams.size(); j++) {
        Exam a = exams.get(i);
        Exam b = exams.get(j);
        if (!a.getSitting().equals(b.getSitting()) && a.sharesStudentsWith(b)) {
          gaps[Math.min(7, a.assignedSlot().daysTo(b.assignedSlot()))]++;
        }
      }
    }
    System.out.println("Group pairs by days apart (0..7+): " + java.util.Arrays.toString(gaps));
    LocalDate last =
        exams.stream().map(e -> e.assignedSlot().date()).max(LocalDate::compareTo).orElseThrow();
    System.out.println("Last exam day " + last);
    System.exit(0); // the solver manager's threads would keep the JVM alive
  }
}
