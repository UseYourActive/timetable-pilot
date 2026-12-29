package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamPlacement;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.planning.entity.Room;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Converts an exam schedule to and from its stored placements (ADR 0003). */
public final class ExamPlacements {

  private ExamPlacements() {}

  /** The placements of every exam that has a slot and a room. */
  public static List<ExamPlacement> of(ExamSchedule schedule) {
    return schedule.getExams().stream()
        .filter(exam -> exam.getSlot() != null && exam.getRoom() != null)
        .map(exam ->
            new ExamPlacement(
                exam.getId(),
                exam.assignedSlot().date(),
                exam.assignedSlot().start(),
                exam.assignedRoom().id()))
        .toList();
  }

  /**
   * Puts the exams of a problem built with {@link ExamService#problemToRead} where the placements
   * say. The slot is looked up in the whole session, because an older schedule may hold an exam
   * that ends after 20:00 (#539), and the room in the whole catalogue, because it may be closed,
   * smaller or of another type by now (#891). A placement whose exam, slot or room is not found is
   * skipped, so the exam stays unplaced. A pinned exam (E10) keeps its agreed time; its room is the
   * stored one, which differs from the agreed one when that was closed at the start of the run.
   */
  public static void apply(ExamSchedule schedule, List<ExamPlacement> placements) {
    Map<String, Exam> exams =
        schedule.getExams().stream().collect(Collectors.toMap(Exam::getId, Function.identity()));
    for (ExamPlacement placement : placements) {
      Exam exam = exams.get(placement.examId());
      if (exam == null) {
        continue;
      }
      ExamSlot slot =
          schedule.getSlots().stream()
              .filter(s -> s.date().equals(placement.date()) && s.start().equals(placement.start()))
              .findFirst()
              .orElse(null);
      Room room =
          schedule.getRooms().stream()
              .filter(r -> r.id().equals(placement.roomId()))
              .findFirst()
              .orElse(null);
      if (slot == null || room == null || (exam.isPinned() && !slot.equals(exam.getSlot()))) {
        continue;
      }
      exam.keepSlot(slot);
      exam.keepRoom(room);
      exam.place(slot, room, exam.isPinned());
    }
  }

  /** The exams in time order (unplaced last), then by id. */
  public static List<Exam> byTime(ExamSchedule schedule) {
    return schedule.getExams().stream()
        .sorted(
            Comparator.comparing(
                    (Exam exam) -> exam.getSlot(), Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(Exam::getId))
        .toList();
  }
}
