package bg.tuvarna.timetable.exams.entity;

import bg.tuvarna.timetable.planning.entity.Room;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Where one exam may be moved by hand (F2, F8).
 *
 * @param days the days with their start times, by date
 * @param rooms the rooms, sorted by id
 * @param timeRefusal why the time is fixed, or empty when it is not agreed (E10)
 * @param roomRefusal why the room is fixed, or empty when it is not agreed (E10)
 * @param movedTogether the other placed exams of the sitting, which a new time moves too (E9)
 */
public record ExamPlaces(
    List<Day> days,
    List<Room> rooms,
    @Nullable String timeRefusal,
    @Nullable String roomRefusal,
    List<Exam> movedTogether) {

  public ExamPlaces {
    days = List.copyOf(days);
    rooms = List.copyOf(rooms);
    movedTogether = List.copyOf(movedTogether);
  }

  /** One exam day with the start times the exam may take, earliest first. */
  public record Day(LocalDate date, List<LocalTime> starts) {

    public Day {
      starts = List.copyOf(starts);
    }
  }
}
