package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamMove;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.planning.entity.Room;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/** Applies an exam moved by hand to a loaded exam schedule (F2, F8, F15). */
final class ExamMoves {

  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd.MM.yyyy 'г.'");

  /**
   * The agreed slots of a session document (E10). {@link Exam#isPinned()} does not know them all:
   * an exam whose agreed slot names no room is not pinned.
   *
   * @param times ids of the exams with an agreed date and start time
   * @param rooms ids of those whose agreed slot also names the room
   */
  record Agreed(Set<String> times, Set<String> rooms) {

    Agreed {
      times = Set.copyOf(times);
      rooms = Set.copyOf(rooms);
    }

    static Agreed of(ExamSessionInput input) {
      return new Agreed(ids(input, false), ids(input, true));
    }

    private static Set<String> ids(ExamSessionInput input, boolean withRoom) {
      return input.exams().stream()
          .filter(exam -> {
            ExamSessionInput.FixedSlot fixed = exam.fixed();
            return fixed != null && (!withRoom || fixed.room() != null);
          })
          .map(ExamSessionInput.ExamInput::id)
          .collect(Collectors.toSet());
    }
  }

  private ExamMoves() {}

  /**
   * Moves one exam; the time or room that is not given stays as it was. A new time also moves every
   * other placed exam of the sitting (E9), each in its own room. Everything is checked first, so a
   * refused move changes nothing. Rules that the new place breaks are reported, not refused.
   *
   * @param schedule the schedule to change
   * @param agreed the agreed slots of its session document (E10)
   * @param nonTeachingDays the days of the session that are non-teaching today
   * @throws IllegalArgumentException when the exam may not take the time or room, stays without one
   *     of them, or already is where the move puts it
   */
  static void apply(
      ExamSchedule schedule, ExamMove move, Agreed agreed, Set<LocalDate> nonTeachingDays) {
    Exam exam = exam(schedule, move.examId());
    ExamSlot slot = exam.getSlot();
    LocalDate date = move.date();
    LocalTime start = move.start();
    if (date != null && start != null) {
      slot = requireTime(schedule, exam, date, start, agreed, nonTeachingDays);
    }
    String roomId = move.roomId();
    Room room = roomId == null ? exam.getRoom() : requireRoom(schedule, exam, roomId, agreed);
    if (slot == null) {
      throw new IllegalArgumentException(
          "Изпит " + exam.getId() + " не е разпределен: посочете дата и начален час");
    }
    if (room == null) {
      throw new IllegalArgumentException(
          "Изпит " + exam.getId() + " не е разпределен: посочете зала");
    }
    boolean newTime = !slot.equals(exam.getSlot());
    if (!newTime && room.equals(exam.getRoom())) {
      throw new IllegalArgumentException(
          "Изпит " + exam.getId() + " вече е в това време и в тази зала: няма промяна");
    }
    if (newTime) {
      for (Exam other : placedWith(schedule, exam)) {
        other.setSlot(slot);
      }
    }
    exam.setSlot(slot);
    exam.setRoom(room);
  }

  /**
   * The exam with this id.
   *
   * @throws IllegalArgumentException when there is none
   */
  static Exam exam(ExamSchedule schedule, String examId) {
    return schedule.getExams().stream()
        .filter(candidate -> candidate.getId().equals(examId))
        .findFirst()
        .orElseThrow(
            () -> new IllegalArgumentException("Няма изпит " + examId + " в изпитния график"));
  }

  /**
   * Checks that the exam, with the placed exams of its sitting, may start at this time: a slot of
   * the session (E1) from which they all end by 20:00, no agreed slot that differs (E10), and no
   * new date that is non-teaching. The time the exam has now is always allowed.
   *
   * @return the slot of the session
   * @throws IllegalArgumentException with the reason when it may not
   */
  static ExamSlot requireTime(
      ExamSchedule schedule,
      Exam exam,
      LocalDate date,
      LocalTime start,
      Agreed agreed,
      Set<LocalDate> nonTeachingDays) {
    ExamSlot slot =
        schedule.getSlots().stream()
            .filter(s -> s.date().equals(date) && s.start().equals(start))
            .findFirst()
            .orElseThrow(() ->
                new IllegalArgumentException(
                    DAY.format(date)
                        + ", "
                        + start
                        + " ч. не е сред дните и началните часове на сесията (E1)"));
    ExamSlot now = exam.getSlot();
    if (slot.equals(now)) {
      return slot;
    }
    for (Exam part : sitting(schedule, exam)) {
      if (agreed.times().contains(part.getId()) && !slot.equals(part.getSlot())) {
        throw new IllegalArgumentException(
            "Изпит " + part.getId() + " има уговорени дата и час и не се мести (E10)");
      }
    }
    if ((now == null || !now.date().equals(date)) && nonTeachingDays.contains(date)) {
      throw new IllegalArgumentException(
          DAY.format(date) + " е неучебен ден по академичния календар");
    }
    requireInTime(exam, slot);
    placedWith(schedule, exam).forEach(other -> requireInTime(other, slot));
    return slot;
  }

  private static void requireInTime(Exam exam, ExamSlot slot) {
    int end = slot.startMinute() + Exam.minutes(exam.getDurationHours());
    if (end > ExamProblemBuilder.DAY_END.toSecondOfDay() / 60) {
      throw new IllegalArgumentException(
          "Изпит "
              + exam.getId()
              + " няма да завърши до "
              + ExamProblemBuilder.DAY_END
              + " ч., ако започне в "
              + slot.start()
              + " ч. (E1)");
    }
  }

  /**
   * Checks that the exam may take this room: one of its candidates (E7), which a closed
   * room never is, and no agreed room that
   * differs (E10).
   *
   * @throws IllegalArgumentException with the reason when it may not
   */
  static Room requireRoom(ExamSchedule schedule, Exam exam, String roomId, Agreed agreed) {
    Room now = exam.getRoom();
    if (now != null && now.id().equals(roomId)) {
      return now;
    }
    Room room = find(schedule.getRooms(), roomId);
    if (room == null || room.isShared()) {
      throw new IllegalArgumentException("Няма зала за изпити " + roomId);
    }
    if (room.closed()) {
      throw new IllegalArgumentException("Зала " + roomId + " е затворена");
    }
    if (agreed.rooms().contains(exam.getId())) {
      throw new IllegalArgumentException(
          "Изпит " + exam.getId() + " има уговорена зала и тя не се сменя (E10)");
    }
    if (!exam.getCandidateRooms().contains(room)) {
      throw new IllegalArgumentException(
          "Зала " + roomId + " не отговаря на нуждите на изпит " + exam.getId() + " (E6, E7)");
    }
    return room;
  }

  private static @Nullable Room find(List<Room> rooms, String roomId) {
    return rooms.stream().filter(room -> room.id().equals(roomId)).findFirst().orElse(null);
  }

  /** Every exam of the same sitting, the exam itself included. */
  private static List<Exam> sitting(ExamSchedule schedule, Exam exam) {
    return schedule.getExams().stream()
        .filter(other -> other.getSitting().equals(exam.getSitting()))
        .toList();
  }

  /** The other exams of the sitting that have a time and a room. */
  private static List<Exam> placedWith(ExamSchedule schedule, Exam exam) {
    return sitting(schedule, exam).stream()
        .filter(other -> !Objects.equals(other.getId(), exam.getId()))
        .filter(other -> other.getSlot() != null && other.getRoom() != null)
        .toList();
  }
}
