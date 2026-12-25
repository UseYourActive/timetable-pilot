package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/**
 * Default minimum days between two exams of a group (F8), set separately for full-time and
 * part-time study: {@code timetable.exams.min-days-between.<full-time|part-time>.<regular|resit>}.
 */
@ApplicationScoped
public class ExamGaps {

  private final int fullTimeRegular;
  private final int fullTimeResit;
  private final int partTimeRegular;
  private final int partTimeResit;

  @Inject
  public ExamGaps(
      @ConfigProperty(
              name = "timetable.exams.min-days-between.full-time.regular",
              defaultValue = "4")
          int fullTimeRegular,
      @ConfigProperty(name = "timetable.exams.min-days-between.full-time.resit", defaultValue = "1")
          int fullTimeResit,
      @ConfigProperty(
              name = "timetable.exams.min-days-between.part-time.regular",
              defaultValue = "4")
          int partTimeRegular,
      @ConfigProperty(name = "timetable.exams.min-days-between.part-time.resit", defaultValue = "1")
          int partTimeResit) {
    this.fullTimeRegular = fullTimeRegular;
    this.fullTimeResit = fullTimeResit;
    this.partTimeRegular = partTimeRegular;
    this.partTimeResit = partTimeResit;
  }

  /** The defaults of the spec: 4 days in a regular session, 1 in a resit session. */
  public static ExamGaps defaults() {
    return new ExamGaps(4, 1, 4, 1);
  }

  /** The configured minimum gap for a study form and kind of exam. */
  public int of(StudyForm form, ExamKind kind) {
    return switch (form) {
      case FULL_TIME -> kind == ExamKind.REGULAR ? fullTimeRegular : fullTimeResit;
      case PART_TIME -> kind == ExamKind.REGULAR ? partTimeRegular : partTimeResit;
    };
  }
}
