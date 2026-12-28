package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.entity.RoomRequest;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Room spellings from data/ai-sit.json resolve to the catalog. */
class RoomNamesTest {

  private final RoomNames names = new RoomNames(Fixtures.rooms());

  @ParameterizedTest(name = "''{0}'' -> {1}")
  @CsvSource(
      delimiter = '|',
      value = {
        "105ТВ|105 ТВ",
        "608 Е|608 Е",
        "608е|608 Е",
        "611E|611 Е",
        "229 NUK|229 НУК",
        "НУК 317|317 НУК",
        "202тв|202 ТВ",
        "409тв|409 ТВ",
        "114 МФ|114 М",
        "608Е/517Е|608 Е,517 Е",
        "307/308 ТВ|307 ТВ,308 ТВ",
        "307ТТВ, 308ТВ|307 ТВ,308 ТВ",
        "307ТВ. 308ТВ|307 ТВ,308 ТВ",
        "201ТВ, 203,ТВ|201 ТВ,203 ТВ",
        "608Е, 408,ТВ|608 Е,408 ТВ",
        "201TB, 202TB, 203TB|201 ТВ,202 ТВ,203 ТВ",
        "308 ТВ/ 307ТВ|308 ТВ,307 ТВ",
        "202ТВ, 301ТВ, 201ТВ|202 ТВ,301 ТВ,201 ТВ"
      })
  void spellings_resolve_to_catalog_rooms(String text, String expected) {
    RoomRequest request = names.parse(text);
    assertThat(request.roomIds()).containsExactlyInAnyOrder(expected.split(","));
    assertThat(request.unknown()).isEmpty();
  }

  @Test
  void a_room_without_a_building_does_not_add_a_building_code() {
    RoomNames catalog =
        new RoomNames(
            List.of(
                new Room("114 М", RoomType.SEMINAR_ROOM, 30, false, false, null),
                new Room("МФ", RoomType.SEMINAR_ROOM, 30, false, false, null)));
    assertThat(catalog.parse("114 МФ").roomIds()).containsExactly("114 М");
  }

  @Test
  void line_breaks_separate_rooms() {
    assertThat(names.parse("408ТВ, \n203ТВ").roomIds())
        .containsExactlyInAnyOrder("408 ТВ", "203 ТВ");
  }

  @Test
  void department_room_means_any_lab_of_the_department() {
    RoomRequest sit = names.parse("Зала на кат. СИТ");
    assertThat(sit.roomIds()).contains("408 ТВ", "201 ТВ").doesNotContain("105 ТВ", "611 Е");
    assertThat(names.parse("зала на СИТ").roomIds()).isEqualTo(sit.roomIds());
    assertThat(names.parse("Зала на КНТ").roomIds()).containsExactlyInAnyOrder("611 Е", "229 НУК");
    RoomRequest unknownDepartment = names.parse("Зала на ХХХ");
    assertThat(unknownDepartment.roomIds()).isEmpty();
    assertThat(unknownDepartment.unknown()).containsExactly("Зала на ХХХ");
    assertThat(RoomNames.department("608 Е")).isNull();
  }

  @Test
  void empty_and_unknown_rooms() {
    assertThat(names.parse("")).isEqualTo(RoomRequest.none());
    assertThat(names.parse(null)).isEqualTo(RoomRequest.none());
    assertThat(names.parse("999ТВ").unknown()).containsExactly("999 ТВ");
    assertThat(names.parse("999").unknown()).containsExactly("999");
    assertThat(names.parse("ТВ").roomIds()).isEmpty();
    assertThat(names.parse("12ХY").unknown()).containsExactly("12 ХУ");
  }

  @Test
  void normalization_maps_latin_lookalikes_to_cyrillic() {
    assertThat(RoomNames.normalize(" 608e  ")).isEqualTo("608Е");
    assertThat(RoomNames.normalize("ABCEHKMOPTXY")).isEqualTo("АВСЕНКМОРТХУ");
  }
}
