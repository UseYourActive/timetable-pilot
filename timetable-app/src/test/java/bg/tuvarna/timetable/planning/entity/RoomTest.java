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

  @Test
  void two_rooms_are_in_the_same_building_only_when_both_have_one_and_it_is_equal() {
    Room e = room("608 Е", RoomType.LECTURE_HALL);

    assertThat(e.sameBuilding(room("12 Е", RoomType.SEMINAR_ROOM))).isTrue();
    assertThat(e.sameBuilding(room("608 ТВ", RoomType.SEMINAR_ROOM))).isFalse();
    assertThat(e.sameBuilding(room("608 М", RoomType.SEMINAR_ROOM))).isFalse();
    assertThat(e.sameBuilding(room("Аула", RoomType.LECTURE_HALL))).isFalse();
    Room gym = room("Спортна зала", RoomType.SPORTS_HALL);
    assertThat(gym.sameBuilding(gym)).isFalse();
  }
}
