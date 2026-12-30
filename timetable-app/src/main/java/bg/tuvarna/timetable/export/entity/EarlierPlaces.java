package bg.tuvarna.timetable.export.entity;

import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.LessonChange.Placement;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Where the moved classes of a published timetable were in the one it replaced (F2, F14, #894).
 *
 * @param byLesson the earlier place of a moved class by its id
 */
public record EarlierPlaces(Map<String, Placement> byLesson) {

  public EarlierPlaces {
    byLesson = Map.copyOf(byLesson);
  }

  /** No class has moved, or there is nothing to compare with. */
  public static EarlierPlaces none() {
    return new EarlierPlaces(Map.of());
  }

  /** The earlier places of the moved classes; added and removed ones have none. */
  public static EarlierPlaces of(TimetableDiff diff) {
    Map<String, Placement> places = new HashMap<>();
    for (LessonChange line : diff.lines()) {
      Placement before = line.before();
      if (line.kind() == LessonChange.Kind.MOVED && before != null) {
        places.put(line.spec().id(), before);
      }
    }
    return new EarlierPlaces(places);
  }

  /** The sheets with the earlier place on every entry of a moved class. */
  public List<Sheet> mark(List<Sheet> sheets) {
    if (byLesson.isEmpty()) {
      return sheets;
    }
    return sheets.stream()
        .map(sheet -> sheet.withEntries(sheet.entries().stream().map(this::mark).toList()))
        .toList();
  }

  private SheetEntry mark(SheetEntry entry) {
    Placement place = byLesson.get(entry.lessonId());
    return place == null ? entry : entry.withEarlier(place);
  }
}
