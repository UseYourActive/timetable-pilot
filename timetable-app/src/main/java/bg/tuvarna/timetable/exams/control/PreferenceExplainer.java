package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.LongSupplier;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * Names the teachers' wishes an exam schedule does not meet, and why (F9, Q002).
 *
 * <p>For each ignored wish it moves the sitting to every slot that would meet the wish and scores
 * the schedule there. The reason names the rules that would get worse at the best such slot: a hard
 * rule, or soft rules (other wishes, spread) that weigh more than the wish. Wishes of a teacher who
 * examines nothing in the session, often a mistyped name, come last.
 *
 * <p>A real session needs almost a second per wish, so the work has a time limit, checked before
 * each wish: the wishes left when it is reached are listed without a reason ({@link #NOT_CHECKED}).
 */
public final class PreferenceExplainer {

  /** Ignored wishes whose reason is worked out; the rest are only named. */
  static final int MAX_EXPLAINED = 50;

  static final String FIXED = "Часът е уговорен предварително (E10)";
  static final String NO_SLOT = "Нито един изпитен час на сесията не отговаря на желанието";
  static final String NOT_CHECKED = "Не е проверено: твърде много пренебрегнати желания";
  static final String HARD = "Би нарушило твърдо правило: ";
  static final String SOFT = "Би струвало повече по други правила: ";
  static final String MISSED = "Решателят не намери по-добрия час в отпуснатото време: ";

  static final String NO_EXAM = "Преподавателят няма изпит в тази сесия";

  private PreferenceExplainer() {}

  /**
   * @param schedule a schedule; it is left as it was
   * @param closed dates that are never named as a better day
   * @param analyze scores a schedule (shallow analysis is enough)
   * @param limit how long reasons are worked out
   * @param nanoTime a clock that never steps back, as {@link System#nanoTime}
   */
  public static List<IgnoredPreference> explain(
      ExamSchedule schedule,
      Set<LocalDate> closed,
      Function<ExamSchedule, ScoreAnalysis<HardSoftScore>> analyze,
      Duration limit,
      LongSupplier nanoTime) {
    long start = nanoTime.getAsLong();
    if (schedule.getPreferences().isEmpty()) {
      return List.of();
    }
    Map<String, List<Exam>> sittings = new LinkedHashMap<>();
    schedule.getExams().stream()
        .filter(exam -> exam.getSlot() != null)
        .forEach(
            exam -> sittings.computeIfAbsent(exam.getSitting(), s -> new ArrayList<>()).add(exam));
    Map<String, List<TeacherPreference>> byTeacher =
        schedule.getPreferences().stream()
            .collect(
                Collectors.groupingBy(
                    TeacherPreference::teacher, LinkedHashMap::new, Collectors.toList()));
    List<Ignored> found = new ArrayList<>();
    for (List<Exam> sitting : sittings.values()) {
      // Each room of a sitting may have its own examiners; an examiner of several counts once.
      Map<String, Exam> examOf = new LinkedHashMap<>();
      sitting.forEach(part -> part.getExaminers().forEach(name -> examOf.putIfAbsent(name, part)));
      for (Map.Entry<String, Exam> entry : examOf.entrySet()) {
        String teacher = entry.getKey();
        Exam exam = entry.getValue();
        int hours = exam.getDurationHours();
        List<TeacherPreference> wishes = byTeacher.getOrDefault(teacher, List.of());
        for (TeacherPreference wish : wishes) {
          if (wish.kind() != PreferenceKind.PREFERRED && wish.overlaps(exam)) {
            found.add(
                new Ignored(
                    teacher,
                    wish.kind(),
                    wish.toString(),
                    exam,
                    sitting,
                    slot -> !closed.contains(slot.date()) && !wish.overlaps(slot, hours)));
          }
        }
        List<TeacherPreference> preferred =
            wishes.stream().filter(wish -> wish.kind() == PreferenceKind.PREFERRED).toList();
        if (!preferred.isEmpty() && preferred.stream().noneMatch(wish -> wish.contains(exam))) {
          found.add(
              new Ignored(
                  teacher,
                  PreferenceKind.PREFERRED,
                  TeacherPreference.describe(preferred),
                  exam,
                  sitting,
                  slot ->
                      !closed.contains(slot.date())
                          && preferred.stream().anyMatch(wish -> wish.contains(slot, hours))));
        }
      }
    }
    List<IgnoredPreference> ignored = new ArrayList<>();
    if (!found.isEmpty()) {
      explainMissed(
          schedule, found, analyze, () -> nanoTime.getAsLong() - start < limit.toNanos(), ignored);
    }
    ignored.addAll(withoutExam(schedule));
    return ignored;
  }

  /** The wishes of teachers who examine nothing in the session, placed or not. */
  private static List<IgnoredPreference> withoutExam(ExamSchedule schedule) {
    Set<String> examiners =
        schedule.getExams().stream()
            .flatMap(exam -> exam.getExaminers().stream())
            .collect(Collectors.toSet());
    return schedule.getPreferences().stream()
        .filter(wish -> !examiners.contains(wish.teacher()))
        .map(wish ->
            new IgnoredPreference(wish.teacher(), wish.kind(), wish.toString(), null, NO_EXAM))
        .toList();
  }

  /** Adds the wishes that placed exams do not meet, each with its reason. */
  private static void explainMissed(
      ExamSchedule schedule,
      List<Ignored> found,
      Function<ExamSchedule, ScoreAnalysis<HardSoftScore>> analyze,
      BooleanSupplier timeLeft,
      List<IgnoredPreference> ignored) {
    ScoreAnalysis<HardSoftScore> base = analyze.apply(schedule);
    for (Ignored one : found) {
      String reason =
          ignored.size() < MAX_EXPLAINED && timeLeft.getAsBoolean()
              ? reason(schedule, one.exam(), one.sitting(), one.meets(), analyze, base)
              : NOT_CHECKED;
      ignored.add(
          new IgnoredPreference(
              one.teacher(),
              one.kind(),
              one.wish(),
              ExamExplainer.describeFact(one.exam()),
              reason));
    }
  }

  /** An ignored wish before its reason is known. */
  private record Ignored(
      String teacher,
      PreferenceKind kind,
      String wish,
      Exam exam,
      List<Exam> sitting,
      Predicate<ExamSlot> meets) {}

  private static String reason(
      ExamSchedule schedule,
      Exam exam,
      List<Exam> sitting,
      Predicate<ExamSlot> meets,
      Function<ExamSchedule, ScoreAnalysis<HardSoftScore>> analyze,
      ScoreAnalysis<HardSoftScore> base) {
    if (sitting.stream().anyMatch(Exam::isPinned) || exam.getCandidateSlots().size() == 1) {
      return FIXED;
    }
    List<ExamSlot> alternatives = exam.getCandidateSlots().stream().filter(meets).toList();
    if (alternatives.isEmpty()) {
      return NO_SLOT;
    }
    Map<Exam, @Nullable ExamSlot> original = new HashMap<>();
    sitting.forEach(part -> original.put(part, part.getSlot()));
    @Nullable ExamSlot bestSlot = null;
    @Nullable ScoreAnalysis<HardSoftScore> best = null;
    try {
      for (ExamSlot slot : alternatives) {
        sitting.forEach(part -> part.setSlot(slot));
        ScoreAnalysis<HardSoftScore> there = analyze.apply(schedule);
        if (best == null || there.score().compareTo(best.score()) > 0) {
          best = there;
          bestSlot = slot;
        }
      }
    } finally {
      sitting.forEach(part -> part.setSlot(original.get(part)));
    }
    ScoreAnalysis<HardSoftScore> at = Objects.requireNonNull(best);
    if (at.score().compareTo(base.score()) >= 0) {
      return MISSED + bestSlot;
    }
    boolean hard = at.score().hardScore() < base.score().hardScore();
    return (hard ? HARD : SOFT) + bestSlot + " – " + String.join(", ", worse(base, at, hard));
  }

  /** The rules whose score is lower in {@code after}, of the given level. */
  static List<String> worse(
      ScoreAnalysis<HardSoftScore> before, ScoreAnalysis<HardSoftScore> after, boolean hard) {
    Map<String, HardSoftScore> was = scores(before);
    List<String> rules = new ArrayList<>();
    scores(after)
        .forEach((name, score) -> {
          HardSoftScore old = was.getOrDefault(name, HardSoftScore.ZERO);
          int lost =
              hard ? old.hardScore() - score.hardScore() : old.softScore() - score.softScore();
          if (lost > 0) {
            rules.add(
                ExamRule.byId(name)
                    .map(rule -> rule.specRule() + " " + rule.description())
                    .orElse(name));
          }
        });
    return rules;
  }

  private static Map<String, HardSoftScore> scores(ScoreAnalysis<HardSoftScore> analysis) {
    Map<String, HardSoftScore> scores = new LinkedHashMap<>();
    analysis
        .constraintAnalyses()
        .forEach(c -> scores.put(c.constraintRef().constraintName(), c.score()));
    return scores;
  }
}
