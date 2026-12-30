package bg.tuvarna.timetable.exams.entity;

/**
 * An examiner whose weekly classes are not known, so rule E18 does not see them.
 *
 * @param name the name as the exams have it
 * @param reason why no teacher of the weekly timetable was taken
 */
public record UncheckedExaminer(String name, Reason reason) {

  /** Why an examiner is no teacher of the weekly timetable. */
  public enum Reason {
    /** No teacher has this name. */
    NOT_FOUND,
    /** Several teachers may be meant. */
    AMBIGUOUS
  }
}
