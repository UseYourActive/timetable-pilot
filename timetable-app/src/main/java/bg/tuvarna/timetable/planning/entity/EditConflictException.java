package bg.tuvarna.timetable.planning.entity;

/**
 * A change by hand that cannot be saved (HTTP 409): someone else saved first, or the timetable is
 * not in the state the change needs.
 */
public class EditConflictException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public EditConflictException(String message) {
    super(message);
  }

  /** The editor loaded an older version than the one stored. */
  public static EditConflictException staleVersion(int sent, int stored) {
    return new EditConflictException(
        "Разписът е променен от друг потребител (версия "
            + sent
            + ", текуща "
            + stored
            + "); заредете го отново");
  }

  /** Only classes of the published timetable can be recorded as not held. */
  public static EditConflictException notPublished() {
    return new EditConflictException(
        "Само занятие от публикуван разпис може да отпадне, а този разпис не е публикуван");
  }

  /** Only a solved draft can be changed. */
  public static EditConflictException notADraft(RunStatus status, Publication publication) {
    String why =
        status != RunStatus.SOLVED
            ? "не е завършен успешно"
            : publication == Publication.PUBLISHED ? "е публикуван" : "е отменен";
    return new EditConflictException("Разписът не може да бъде променен: " + why);
  }
}
