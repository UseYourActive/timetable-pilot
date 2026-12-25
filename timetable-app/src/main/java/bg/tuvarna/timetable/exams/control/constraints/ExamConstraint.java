package bg.tuvarna.timetable.exams.control.constraints;

import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;

/** An exam rule (ADR 0012): a {@link PlanningConstraint} that only the exam solver collects. */
abstract class ExamConstraint implements PlanningConstraint {

  /** The rule this constraint implements. */
  abstract ExamRule examRule();

  @Override
  public final String id() {
    return examRule().id();
  }

  @Override
  public final boolean forExams() {
    return true;
  }
}
