package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.GridApi;
import bg.tuvarna.timetable.api.model.AcademicHour;
import bg.tuvarna.timetable.api.model.GridDay;
import bg.tuvarna.timetable.api.model.TimeGrid;
import jakarta.annotation.security.PermitAll;
import java.time.format.DateTimeFormatter;
import java.util.List;

/** The fixed weekly grid, with the column labels of the part-time sheets (R9). */
@PermitAll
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
        .hours(hours(bg.tuvarna.timetable.planning.entity.TimeGrid.hours()))
        .partTimeHours(hours(bg.tuvarna.timetable.planning.entity.TimeGrid.partTimeHours()))
        .classStartHours(bg.tuvarna.timetable.planning.entity.TimeGrid.CLASS_START_HOURS)
        .longClassStartHours(bg.tuvarna.timetable.planning.entity.TimeGrid.LONG_CLASS_START_HOURS);
  }

  private static List<AcademicHour> hours(
      List<bg.tuvarna.timetable.planning.entity.AcademicHour> hours) {
    return hours.stream()
        .map(hour ->
            new AcademicHour()
                .index(hour.index())
                .start(hour.start().format(HH_MM))
                .end(hour.end().format(HH_MM))
                .period(hour.period())
                .lunchAfter(
                    hour.index()
                        == bg.tuvarna.timetable.planning.entity.TimeGrid.LAST_HOUR_BEFORE_LUNCH))
        .toList();
  }
}
