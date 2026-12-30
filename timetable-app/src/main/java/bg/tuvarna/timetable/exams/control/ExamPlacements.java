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

  /**
   * Prepares a run that starts from an earlier schedule of the same session (F2), for a problem of
   * {@link ExamService#problem}. An exam starts at its old place when it may still take that slot
   * and that room; otherwise it starts without a place. No candidate is ever added, so a closed day
   * or room does not come back. An agreed slot (E10) wins: a pinned exam is not touched, and an
   * exam with only an agreed slot keeps it and takes its old room when it still may. Placements of
   * unknown exams are skipped.
   */
  public static void startFrom(ExamSchedule schedule, List<ExamPlacement> placements) {
    Map<String, Exam> exams =
        schedule.getExams().stream().collect(Collectors.toMap(Exam::getId, Function.identity()));
    for (ExamPlacement placement : placements) {
      Exam exam = exams.get(placement.examId());
      if (exam == null) {
        continue;
      }
      exam.rememberOldPlace(placement);
      if (!exam.isPinned()) {
        start(exam, placement);
      }
    }
  }

  private static void start(Exam exam, ExamPlacement old) {
    Room room =
        exam.getCandidateRooms().stream()
            .filter(r -> r.id().equals(old.roomId()))
            .findFirst()
            .orElse(null);
    ExamSlot slot = exam.getSlot(); // only an agreed slot is set before the run (E10)
    if (slot == null) {
      slot =
          exam.getCandidateSlots().stream()
              .filter(s -> s.date().equals(old.date()) && s.start().equals(old.start()))
              .findFirst()
              .orElse(null);
      if (slot == null || room == null) {
        return;
      }
    }
    exam.place(slot, room, false);
    exam.rememberStart();
  }

  /**
   * The exams that are not where the schedule given to {@link #startFrom} had them: another date,
   * hour or room, or no place at all. Unlike rule E19 it counts the exams whose old place is not
   * allowed any more. 0 for a run that did not start from a schedule.
   */
  public static int moved(ExamSchedule schedule) {
    return (int) schedule.getExams().stream().filter(Exam::movedFromOldPlace).count();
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
