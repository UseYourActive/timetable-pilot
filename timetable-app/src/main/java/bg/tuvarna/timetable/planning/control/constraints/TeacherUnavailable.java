package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.time.LocalDate;

/**
 * R11: a teacher's fixed weekly commitments (councils, committees) block their time; a part-time
 * date before the full-time term starts is not blocked by them (open question R9f). A dated absence
 * blocks the part-time classes of its date, before the term too; a weekly class stays and needs a
 * substitute. A class that overlaps both counts once.
 */
public final class TeacherUnavailable implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHER_UNAVAILABLE.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .filter(lesson -> hasWeeklyCommitment(lesson) || hasDatedAbsence(lesson))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }

  private static boolean hasWeeklyCommitment(Lesson lesson) {
    return lesson.inTerm()
        && lesson.getTeacher().isBlocked(lesson.getDay(), lesson.getStartHour(), lesson.getHours());
  }

  private static boolean hasDatedAbsence(Lesson lesson) {
    LocalDate date = lesson.slot().date();
    return date != null
        && lesson.getTeacher().isAbsent(date, lesson.getStartHour(), lesson.getHours());
  }
}
