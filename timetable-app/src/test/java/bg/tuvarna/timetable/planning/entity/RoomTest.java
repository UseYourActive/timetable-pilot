package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class RoomTest {

  private static Room room(String id, RoomType type) {
    return new Room(id, type, 30, false, false, null);
  }

  @Test
  void the_building_is_the_part_of_the_id_after_the_first_space() {
    assertThat(room("608 Е", RoomType.LECTURE_HALL).building()).isEqualTo("Е");
    assertThat(room("101 УПБ", RoomType.SEMINAR_ROOM).building()).isEqualTo("УПБ");
  }

  @Test
  void a_shared_facility_has_no_building_although_its_id_has_a_space() {
    assertThat(room("Спортна зала", RoomType.SPORTS_HALL).building()).isNull();
  }

  @Test
  void an_id_without_a_space_has_no_building() {
    assertThat(room("Аула", RoomType.LECTURE_HALL).building()).isNull();
  }
}
