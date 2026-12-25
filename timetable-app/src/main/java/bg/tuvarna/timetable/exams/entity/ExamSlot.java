package bg.tuvarna.timetable.exams.entity;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * One exam start: an exam day of the session and a start time (ADR 0012).
 *
 * @param date the exam day
 * @param start the start time
 * @param dayIndex 0 for the first exam day of the session, 1 for the next one, and so on
 */
public record ExamSlot(LocalDate date, LocalTime start, int dayIndex)
    implements Comparable<ExamSlot> {

  private static final DateTimeFormatter LABEL = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  /** Start in minutes after midnight. */
  public int startMinute() {
    return start.getHour() * 60 + start.getMinute();
  }

  /** Days from this slot's date to the other one, never negative. */
  public int daysTo(ExamSlot other) {
    return (int) Math.abs(other.date.toEpochDay() - date.toEpochDay());
  }

  @Override
  public int compareTo(ExamSlot other) {
    int byDate = date.compareTo(other.date);
    return byDate != 0 ? byDate : start.compareTo(other.start);
  }

  @Override
  public String toString() {
    return LABEL.format(date) + " " + start;
  }
}
