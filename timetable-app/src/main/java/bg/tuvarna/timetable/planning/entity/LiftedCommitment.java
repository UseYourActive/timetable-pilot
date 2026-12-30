package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalTime;

/**
 * The decision „Не е заетост“ of staff: the commitment of this teacher at these hours does not
 * block (F6, R11).
 *
 * @param teacher teacher name, without outer spaces
 * @param day day of the week
 * @param from start time of the commitment
 * @param to end time of the commitment
 */
public record LiftedCommitment(String teacher, DayOfWeek day, LocalTime from, LocalTime to) {

  public LiftedCommitment {
    teacher = teacher.strip();
  }
}
