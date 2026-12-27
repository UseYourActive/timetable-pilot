package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Objects;

/** R9: no part-time class on a holiday or a Sunday (the official sheets run Monday to Saturday). */
public final class PartTimeHoliday implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.PART_TIME_HOLIDAY.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.datedLessons(factory)
        .join(PartTimePeriod.class)
        .filter((lesson, period) -> {
          LocalDate date = Objects.requireNonNull(lesson.slot().date());
          return period.isHoliday(date) || date.getDayOfWeek() == DayOfWeek.SUNDAY;
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
