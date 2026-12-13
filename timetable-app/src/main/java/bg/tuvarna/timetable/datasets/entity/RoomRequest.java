package bg.tuvarna.timetable.datasets.entity;

import java.util.List;
import java.util.Set;

/**
 * The rooms a perfokarta row asks for, resolved against the catalog.
 *
 * @param roomIds catalog rooms named in the text (any one of them will do)
 * @param unknown names that are not in the catalog
 */
public record RoomRequest(Set<String> roomIds, List<String> unknown) {

  public RoomRequest {
    roomIds = Set.copyOf(roomIds);
    unknown = List.copyOf(unknown);
  }

  public static RoomRequest none() {
    return new RoomRequest(Set.of(), List.of());
  }
}
