package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.entity.Semester;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * The exams proposed for a full-time regular session (F8), a list for staff to choose from.
 *
 * @param semester the semester whose lectures were read
 * @param academicYear first year of the academic year of the lectures, such as 2026; null without
 *     exams or when the lectures name no year
 * @param exams the exams, ready for {@link ExamSessionInput}
 */
public record ExamProposal(
    Semester semester, @Nullable Integer academicYear, List<ExamInput> exams) {

  public ExamProposal {
    exams = List.copyOf(exams);
  }
}
