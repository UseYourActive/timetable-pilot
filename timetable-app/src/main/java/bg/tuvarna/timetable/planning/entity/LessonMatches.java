package bg.tuvarna.timetable.planning.entity;

import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * Which weekly classes of a newer import are the same as those of an older one (F2).
 *
 * @param newerByOlder the id in the newer import for each recognised id of the older one
 * @param olderByNewer the same pairs the other way round
 * @param added weekly classes only the newer import has
 * @param removed weekly classes only the older import has
 */
public record LessonMatches(
    Map<String, String> newerByOlder, Map<String, String> olderByNewer, int added, int removed) {

  public LessonMatches {
    newerByOlder = Map.copyOf(newerByOlder);
    olderByNewer = Map.copyOf(olderByNewer);
  }

  /** The number of classes both imports have. */
  public int recognised() {
    return newerByOlder.size();
  }

  /** The id of this class of the older import in the newer one; null when it is not there. */
  public @Nullable String newerId(String olderId) {
    return newerByOlder.get(olderId);
  }

  /** The id of this class of the newer import in the older one; null when it was not there. */
  public @Nullable String olderId(String newerId) {
    return olderByNewer.get(newerId);
  }
}
