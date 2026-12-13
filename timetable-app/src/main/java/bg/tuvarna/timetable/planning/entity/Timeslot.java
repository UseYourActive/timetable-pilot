package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;

/**
 * Where a class starts in the repeating week: a day and the academic hour it starts at.
 *
 * @param day teaching day
 * @param startHour 1-based academic hour (see {@link TimeGrid})
 */
public record Timeslot(DayOfWeek day, int startHour) {

  @Override
  public String toString() {
    return TimeGrid.dayLabel(day) + " " + TimeGrid.hour(startHour).start();
  }
}
