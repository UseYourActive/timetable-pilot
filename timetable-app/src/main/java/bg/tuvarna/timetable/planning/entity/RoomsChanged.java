package bg.tuvarna.timetable.planning.entity;

/**
 * The CDI event fired in the transaction that changes a value of a room: imports kept in memory
 * hold room texts already resolved against the catalogue, and the room sheets show type and seats.
 * Only confirming a room, or saving equal values, fires none.
 */
public record RoomsChanged() {}
