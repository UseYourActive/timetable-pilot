package bg.tuvarna.timetable.settings.boundary;

import bg.tuvarna.timetable.api.model.NonTeachingDay;
import java.util.List;

/** Maps the non-teaching days of the academic calendar to the DTO of the contract. */
final class NonTeachingDays {

  private NonTeachingDays() {}

  /** One DTO per day, in the given order; a single day has no {@code lastDay}. */
  static List<NonTeachingDay> dtos(
      List<bg.tuvarna.timetable.settings.entity.NonTeachingDay> days) {
    return days.stream()
        .map(day ->
            new NonTeachingDay()
                .name(day.name())
                .firstDay(day.first())
                .lastDay(day.last().equals(day.first()) ? null : day.last()))
        .toList();
  }
}
