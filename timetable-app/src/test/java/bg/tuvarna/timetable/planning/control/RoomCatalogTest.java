package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.db.Tables.ROOM;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.util.List;
import org.jooq.DSLContext;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The catalog read through Panache returns exactly what the former jOOQ query returned. */
@QuarkusTest
@Tag("component")
class RoomCatalogTest {

  @Inject RoomCatalog catalog;
  @Inject DSLContext dsl;

  @Test
  void returns_the_same_rooms_as_the_former_query_with_type_capacity_and_equipment() {
    List<Room> before =
        dsl.selectFrom(ROOM)
            .orderBy(ROOM.ID)
            .fetch(r ->
                new Room(
                    r.getId(),
                    RoomType.valueOf(r.getRoomType()),
                    r.getCapacity(),
                    r.getHasProjector(),
                    r.getHasPc(),
                    r.getDepartment()));

    List<Room> rooms = catalog.rooms();

    assertThat(rooms).isNotEmpty().containsExactlyElementsOf(before);
    assertThat(rooms)
        .contains(new Room("408 ТВ", RoomType.COMPUTER_LAB, 30, true, true, "СИТ"))
        .contains(new Room("608 Е", RoomType.LECTURE_HALL, 200, true, true, null));
  }
}
