package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/** A publication step that the current state of a timetable does not allow (HTTP 409). */
public class TransitionNotAllowedException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public TransitionNotAllowedException(@Nullable Publication from, Publication.Action action) {
    super(message(from, action));
  }

  private static String message(@Nullable Publication from, Publication.Action action) {
    String step = action == Publication.Action.PUBLISH ? "публикуван" : "отменен";
    String state =
        from == null
            ? "не е завършен успешно"
            : switch (from) {
              case DRAFT -> "е чернова";
              case PUBLISHED -> "вече е публикуван";
              case CANCELLED -> "е отменен";
            };
    return "Разписът не може да бъде " + step + ": " + state;
  }
}
