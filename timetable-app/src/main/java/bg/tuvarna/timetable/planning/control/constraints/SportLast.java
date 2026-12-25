package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R8: sport is a subgroup's last class of the day: a strong preference (soft, weighted). */
public final class SportLast implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.SPORT_LAST.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(lesson -> SharedStreams.PLACED.test(lesson) && lesson.getType() == LessonType.SPORT)
        .join(
            SharedStreams.placed(factory),
            Joiners.equal(Lesson::getDay),
            Joiners.lessThan(Lesson::getStartHour),
            Joiners.filtering((sport, later) ->
                sport.sharesGroupWith(later) && sport.getWeeks().overlaps(later.getWeeks())))
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(id());
  }
}
