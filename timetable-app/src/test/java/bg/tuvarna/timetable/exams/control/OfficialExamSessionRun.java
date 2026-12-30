package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting;
import bg.tuvarna.timetable.planning.control.OfficialTimetable;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Rule.Level;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import bg.tuvarna.timetable.settings.entity.PublicHolidays;
import java.time.Duration;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Manual benchmark (not a test): {@code java ... OfficialExamSessionRun [seconds]
 * [synthetic|regular|resit|part-time|part-time-weekly|part-time-weekly-off]}. Solves an exam
 * session and prints score, time, broken rules and the shortest gaps.
 *
 * <p>The two last modes plan the part-time session, with the public holidays closed, next to the
 * official weekly timetable, with the rules E17 and E18 on or off, and also count the exams that
 * meet a weekly class. Only lectures count for examiners there: the teachers of many labs of that
 * file were assigned by a script (data/umo/README.md).
 */
final class OfficialExamSessionRun {

  /** The first teaching day of winter 2026/2027 ({@code timetable.term.start-date}). */
  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 14);

  private OfficialExamSessionRun() {}

  public static void main(String[] args) {
    int seconds = args.length > 0 ? Integer.parseInt(args[0]) : 60;
    String which = args.length > 1 ? args[1] : "regular";
    ExamSessionInput input =
        switch (which) {
          case "synthetic" -> ExamSolveFixtures.synthetic();
          case "resit" -> OfficialExams.fullTimeResit(ExamSolveFixtures.official());
          case "part-time-weekly", "part-time-weekly-off" ->
              OfficialExams.partTime(ExamSolveFixtures.official()).closedAlsoOn(holidays());
          case "part-time" -> OfficialExams.partTime(ExamSolveFixtures.official());
          default -> OfficialExams.fullTimeRegular(ExamSolveFixtures.official());
        };
    ExamService service =
        ExamSolveFixtures.service(
            which.equals("part-time-weekly-off")
                ? withoutWeeklyRules()
                : ExamSolveFixtures.defaultWeights());
    ExamSchedule problem = service.problem(input, Fixtures.rooms());
    if (which.startsWith("part-time-weekly")) {
      addWeeklyClasses(problem);
    }
    long start = System.nanoTime();
    ExamSchedule solved = service.solve(problem, Duration.ofSeconds(seconds));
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
    if (which.startsWith("part-time-weekly")) {
      countWeeklyClashes(solved);
    }
    System.exit(0); // the solver manager's threads would keep the JVM alive
  }

  /** The public holidays of the two years of the session. */
  private static List<LocalDate> holidays() {
    return Stream.of(OfficialExams.PART_TIME_FIRST, OfficialExams.PART_TIME_LAST)
        .flatMap(day -> PublicHolidays.of(day.getYear()).stream())
        .flatMap(day -> day.dates().stream())
        .toList();
  }

  /** The default weights with E17 and E18 switched off. */
  private static ExamConstraintWeights withoutWeeklyRules() {
    Map<String, Setting> settings = new HashMap<>();
    ExamConstraintWeights defaults = ExamSolveFixtures.defaultWeights();
    for (ExamRule rule : ExamRule.values()) {
      settings.put(rule.id(), defaults.settingOf(rule));
    }
    settings.put(ExamRule.ROOM_WEEKLY_CLASS.id(), new Setting(Level.OFF, 1));
    settings.put(ExamRule.TEACHER_WEEKLY_CLASS.id(), new Setting(Level.OFF, 1));
    return new ExamConstraintWeights(settings);
  }

  private static void addWeeklyClasses(ExamSchedule problem) {
    WeeklyClasses found = WeeklyClasses.of(OfficialTimetable.load(), TERM_START, problem);
    problem.setWeeklyClasses(
        found.classes().stream()
            .map(weekly -> weekly.type() == LessonType.LECTURE ? weekly : withoutExaminers(weekly))
            .toList());
    long examiners =
        problem.getExams().stream()
            .flatMap(exam -> exam.getExaminers().stream())
            .distinct()
            .count();
    Map<UncheckedExaminer.Reason, Long> reasons =
        found.unchecked().stream()
            .collect(Collectors.groupingBy(UncheckedExaminer::reason, Collectors.counting()));
    System.out.println(
        "Weekly classes on exam days "
            + found.classes().size()
            + ", examiners found "
            + (examiners - found.unchecked().size())
            + " of "
            + examiners
            + ", others "
            + reasons);
  }

  private static WeeklyClass withoutExaminers(WeeklyClass weekly) {
    return new WeeklyClass(
        weekly.lessonId(),
        weekly.date(),
        weekly.start(),
        weekly.end(),
        weekly.roomId(),
        weekly.discipline(),
        weekly.type(),
        weekly.teacher(),
        List.of());
  }

  /** Counts exams, not classes, without the rules, so that both modes are counted alike. */
  private static void countWeeklyClashes(ExamSchedule solved) {
    List<Exam> weekdays =
        solved.getExams().stream()
            .filter(exam -> exam.getSlot() != null)
            .filter(exam -> isTeachingWeekday(exam.assignedSlot().date()))
            .toList();
    System.out.println(
        "Exams on a weekday in the term "
            + weekdays.size()
            + ", in a room with a class "
            + solved.getExams().stream()
                .filter(exam -> exam.getRoom() != null)
                .filter(exam ->
                    meets(solved, exam, weekly -> weekly.roomId().equals(exam.assignedRoom().id())))
                .count()
            + ", during a lecture of an examiner "
            + solved.getExams().stream()
                .filter(exam -> meets(solved, exam, weekly -> weekly.isTaughtByExaminerOf(exam)))
                .count());
  }

  private static boolean meets(ExamSchedule solved, Exam exam, Predicate<WeeklyClass> which) {
    return solved.getWeeklyClasses().stream()
        .anyMatch(weekly -> weekly.overlapMinutes(exam) > 0 && which.test(weekly));
  }

  private static boolean isTeachingWeekday(LocalDate date) {
    int week = TermCalendar.week(TERM_START, date);
    return TimeGrid.DAYS.contains(date.getDayOfWeek()) && week >= 1 && week <= WeekSet.TERM_WEEKS;
  }
}
