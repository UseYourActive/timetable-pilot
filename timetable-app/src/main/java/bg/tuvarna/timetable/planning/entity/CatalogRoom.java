package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/**
 * A room with what only staff need to know about it; the solver works with {@link Room} alone.
 *
 * @param room the room as planning sees it
 * @param confirmed a person has checked its values
 * @param closedReason why it is closed; only for a closed room, and optional there
 */
public record CatalogRoom(Room room, boolean confirmed, @Nullable String closedReason) {}
