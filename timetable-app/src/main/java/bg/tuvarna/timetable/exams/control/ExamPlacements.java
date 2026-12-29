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
   * that ends after 20:00 (#539). A placement whose exam, slot or room is not found is skipped, so
   * the exam stays unplaced; a pinned exam (E10) keeps its agreed place.
   */
  public static void apply(ExamSchedule schedule, List<ExamPlacement> placements) {
    Map<String, Exam> exams =
        schedule.getExams().stream().collect(Collectors.toMap(Exam::getId, Function.identity()));
    for (ExamPlacement placement : placements) {
      Exam exam = exams.get(placement.examId());
      if (exam == null || exam.isPinned()) {
        continue;
      }
      ExamSlot slot =
          schedule.getSlots().stream()
              .filter(s -> s.date().equals(placement.date()) && s.start().equals(placement.start()))
              .findFirst()
              .orElse(null);
      Room room =
          exam.getCandidateRooms().stream()
              .filter(r -> r.id().equals(placement.roomId()))
              .findFirst()
              .orElse(null);
      if (slot != null && room != null) {
        exam.keepSlot(slot);
        exam.place(slot, room, false);
      }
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
