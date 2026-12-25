package bg.tuvarna.timetable.exams.control.constraints;

import bg.tuvarna.timetable.exams.entity.Exam;

/** Penalty of two overlapping exams. */
final class Overlaps {

  private Overlaps() {}

  /** Overlapping minutes in quarter hours, rounded up. */
  static int quarters(Exam first, Exam second) {
    return (first.overlapMinutes(second) + 14) / 15;
  }
}
