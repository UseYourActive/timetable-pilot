package bg.tuvarna.timetable.export.entity;

import bg.tuvarna.timetable.planning.entity.RoomType;

/**
 * The header of a room sheet.
 *
 * @param id room id, such as "608 Е"
 * @param type room type
 * @param capacity seats
 * @param occupancy percent of the week taken by weekly classes, with one decimal
 */
public record SheetRoom(String id, RoomType type, int capacity, double occupancy) {}
