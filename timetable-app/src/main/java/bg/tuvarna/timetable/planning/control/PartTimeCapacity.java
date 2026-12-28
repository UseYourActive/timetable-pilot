package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Explains part-time clashes that the data makes unavoidable (R9): a teacher with more part-time
 * sessions than free 3-hour blocks in the period. A block is free when no dated absence of the
 * teacher overlaps it, the teacher has no weekly commitment then (from the term start) and no
 * weekly class of the same term week overlaps it. The solver then has to put two sessions of that
 * teacher in one block, which the teacher-conflict rule reports; this says why.
 */
public final class PartTimeCapacity {

  /** Length of a part-time session in teaching hours. */
  static final int SESSION_HOURS = 3;

  /** The rules a shortfall forces: two sessions in one block, or one in a blocked time. */
  private static final Set<Rule> EXPLAINED =
      Set.of(Rule.TEACHER_CONFLICT, Rule.TEACHER_UNAVAILABLE);

  private PartTimeCapacity() {}

  /**
   * A teacher who cannot teach all part-time sessions in separate blocks.
   *
   * @param teacher the teacher
   * @param sessions part-time sessions of the teacher
   * @param freeBlocks 3-hour blocks of the period the teacher is free in
   */
  public record Shortfall(Teacher teacher, int sessions, int freeBlocks) {

    /** The explanation shown with the teacher conflicts. */
    public String describe() {
      return teacher.name()
          + ": "
          + sessions
          + " задочни занятия, а свободните 3-часови блока в периода са "
          + freeBlocks;
    }
  }

  /**
   * The teachers of a timetable whose part-time sessions exceed their free blocks, most short
   * first. Weekly classes count where they are placed; unplaced ones leave the blocks free.
   */
  public static List<Shortfall> of(List<Lesson> lessons, List<PartTimePeriod> periods) {
    if (periods.isEmpty()) {
      return List.of();
    }
    PartTimePeriod period = periods.getFirst();
    Map<Teacher, List<Lesson>> dated = new LinkedHashMap<>();
    Map<Teacher, List<Lesson>> weekly = new LinkedHashMap<>();
    for (Lesson lesson : lessons) {
      if (isPartTime(lesson)) {
        dated.computeIfAbsent(lesson.getTeacher(), t -> new ArrayList<>()).add(lesson);
      } else if (lesson.getTimeslot() != null) {
        weekly.computeIfAbsent(lesson.getTeacher(), t -> new ArrayList<>()).add(lesson);
      }
    }
    List<Shortfall> shortfalls = new ArrayList<>();
    dated.forEach((teacher, sessions) -> {
      int free =
          (int)
              period.timeslots(SESSION_HOURS).stream()
                  .filter(slot ->
                      isFree(teacher, slot, period, weekly.getOrDefault(teacher, List.of())))
                  .count();
      if (sessions.size() > free) {
        shortfalls.add(new Shortfall(teacher, sessions.size(), free));
      }
    });
    shortfalls.sort(
        Comparator.comparingInt((Shortfall s) -> s.freeBlocks() - s.sessions())
            .thenComparing(s -> s.teacher().name()));
    return List.copyOf(shortfalls);
  }

  /**
   * The violations with the shortfalls of the timetable added as causes of the teacher conflicts
   * and of classes in a teacher's blocked time.
   */
  public static List<ViolationSummary> explain(
      List<ViolationSummary> violations, Timetable timetable) {
    List<String> causes =
        of(timetable.getLessons(), timetable.getPartTimePeriods()).stream()
            .map(Shortfall::describe)
            .toList();
    if (causes.isEmpty()) {
      return violations;
    }
    return violations.stream()
        .map(v -> EXPLAINED.contains(v.rule()) ? v.withCauses(causes) : v)
        .toList();
  }

  /** A part-time class: placed on a date, or with dates as candidates (R9). */
  private static boolean isPartTime(Lesson lesson) {
    if (lesson.getTimeslot() != null) {
      return lesson.isDated();
    }
    return !lesson.getCandidateTimeslots().isEmpty()
        && lesson.getCandidateTimeslots().getFirst().isDated();
  }

  private static boolean isFree(
      Teacher teacher, Timeslot block, PartTimePeriod period, List<Lesson> weekly) {
    LocalDate date = block.date();
    if (date == null) {
      return true;
    }
    if (teacher.isAbsent(date, block.startHour(), SESSION_HOURS)) {
      return false;
    }
    if (period.termStart() == null) {
      return true;
    }
    int week = TermCalendar.week(period.termStart(), date);
    if (week < 1) {
      return true;
    }
    if (teacher.isBlocked(block.day(), block.startHour(), SESSION_HOURS)) {
      return false;
    }
    int end = block.startHour() + SESSION_HOURS;
    return weekly.stream()
        .noneMatch(lesson ->
            lesson.getDay() == block.day()
                && lesson.getWeeks().contains(week)
                && lesson.getStartHour() < end
                && block.startHour() < lesson.getEndHour());
  }
}
