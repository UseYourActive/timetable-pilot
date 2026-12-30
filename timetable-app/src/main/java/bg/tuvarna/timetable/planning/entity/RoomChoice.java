package bg.tuvarna.timetable.planning.entity;

/**
 * A room a class may use, seen from one time of the week.
 *
 * @param room the room
 * @param free whether the class would share it with no other class at that time (R10)
 */
public record RoomChoice(Room room, boolean free) {}
