package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Pins and unpins classes of a loaded timetable (F2). */
public final class Pins {

  private Pins() {}

  /**
   * Pins or unpins the given classes; the others keep their pin.
   *
   * @throws IllegalArgumentException when no class is given, a class does not exist, or a class to
   *     pin has no time or room; the timetable is unchanged then
   */
  public static void apply(Timetable timetable, List<String> lessonIds, boolean pinned) {
    if (lessonIds.isEmpty()) {
      throw new IllegalArgumentException("Посочете поне едно занятие");
    }
    Map<String, Lesson> lessons =
        timetable.getLessons().stream()
            .collect(Collectors.toMap(Lesson::getId, Function.identity()));
    List<Lesson> chosen =
        lessonIds.stream()
            .map(lessonId -> {
              Lesson lesson = lessons.get(lessonId);
              if (lesson == null) {
                throw new IllegalArgumentException("Няма занятие " + lessonId + " в разписа");
              }
              if (pinned && !lesson.isAssigned()) {
                throw new IllegalArgumentException(
                    "Занятието " + lessonId + " не е разпределено и не може да бъде фиксирано");
              }
              return lesson;
            })
            .toList();
    chosen.forEach(lesson -> lesson.setPinned(pinned));
  }
}
