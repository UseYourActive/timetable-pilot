package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.GridApi;
import bg.tuvarna.timetable.api.model.AcademicHour;
import bg.tuvarna.timetable.api.model.GridDay;
import bg.tuvarna.timetable.api.model.TimeGrid;
import java.time.format.DateTimeFormatter;

/** The fixed weekly grid. */
public class GridResource implements GridApi {

  private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

  @Override
  public TimeGrid getTimeGrid() {
    return new TimeGrid()
        .days(
            bg.tuvarna.timetable.planning.entity.TimeGrid.DAYS.stream()
                .map(day ->
                    new GridDay()
                        .day(day.name())
                        .label(bg.tuvarna.timetable.planning.entity.TimeGrid.dayLabel(day)))
                .toList())
        .hours(
            bg.tuvarna.timetable.planning.entity.TimeGrid.hours().stream()
                .map(hour ->
                    new AcademicHour()
                        .index(hour.index())
                        .start(hour.start().format(HH_MM))
                        .end(hour.end().format(HH_MM))
                        .period(hour.period())
                        .lunchAfter(
                            hour.index()
                                == bg.tuvarna.timetable.planning.entity.TimeGrid
                                    .LAST_HOUR_BEFORE_LUNCH))
                .toList());
  }
}
