package bg.tuvarna.timetable.exams.entity;

import java.time.LocalDate;
import java.time.LocalTime;
import org.jspecify.annotations.Nullable;

/**
 * One exam moved by hand (F2, F8, F15).
 *
 * @param examId the exam
 * @param date the new exam day, given together with {@code start}, or empty to keep the time
 * @param start the new start time
 * @param roomId the new room, or empty to keep it
 * @param version the version of the exam schedule the editor loaded
 */
public record ExamMove(
    String examId,
    @Nullable LocalDate date,
    @Nullable LocalTime start,
    @Nullable String roomId,
    int version) {

  public ExamMove {
    if ((date == null) != (start == null)) {
      throw new IllegalArgumentException("Новата дата и началният час се посочват заедно");
    }
    if (date == null && roomId == null) {
      throw new IllegalArgumentException("Посочете нова дата и час, нова зала или и двете");
    }
  }
}
