package bg.tuvarna.timetable.exams.control.constraints;

import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;

/** Penalty of an exam that overlaps another exam or a weekly class. */
final class Overlaps {

  private Overlaps() {}

  /** Overlapping minutes in quarter hours, rounded up. */
  static int quarters(Exam first, Exam second) {
    return quarters(first.overlapMinutes(second));
  }

  /** Overlapping minutes in quarter hours, rounded up. */
  static int quarters(Exam exam, WeeklyClass weekly) {
    return quarters(weekly.overlapMinutes(exam));
  }

  private static int quarters(int minutes) {
    return (minutes + 14) / 15;
  }
}
