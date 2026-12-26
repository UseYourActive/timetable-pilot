package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.IgnoredWish;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.util.List;
import java.util.Optional;

/**
 * R16: a class should keep the wishes staff entered for its teacher. Penalty: every hour in an
 * unwanted hour or, when the teacher has preferred hours, outside them. The match names the ignored
 * wish for the explanation. A part-time date before the term is not judged, as in R11.
 */
public final class TeacherPreference implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHER_PREFERENCE.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .filter(lesson -> lesson.inTerm() && !lesson.getTeacher().wishes().isEmpty())
        .filter(lesson -> ignored(lesson).isPresent())
        .penalize(HardSoftScore.ONE_SOFT, lesson -> ignored(lesson).orElseThrow().hours())
        .justifyWith((lesson, score) ->
            DefaultConstraintJustification.of(score, lesson, ignored(lesson).orElseThrow()))
        .indictWith(lesson -> List.of(lesson))
        .asConstraint(id());
  }

  private static Optional<IgnoredWish> ignored(Lesson lesson) {
    return lesson
        .getTeacher()
        .ignoredWish(lesson.getDay(), lesson.getStartHour(), lesson.getHours());
  }
}
