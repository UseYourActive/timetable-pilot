package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.api.model.PkMembership;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.datasets.entity.WeeklyCommitment;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Week ranges, group labels, memberships and maritime matching. */
class ParsersTest {

  @ParameterizedTest(name = "weeks ''{0}'' -> {1}")
  @CsvSource(
      delimiter = '|',
      value = {
        "1-15|1-15",
        "8-15|8-15",
        "1-3|1-3",
        "2-4|2-4",
        "1-7|1-7",
        "1, 3, 5|1, 3, 5",
        "1-15 нечетни|1, 3, 5, 7, 9, 11, 13, 15",
        "1-15 четни|2, 4, 6, 8, 10, 12, 14",
        "odd|1, 3, 5, 7, 9, 11, 13, 15",
        "even|2, 4, 6, 8, 10, 12, 14",
        "1 - 15|1-15",
        "1  -  3 5|1-3, 5",
        "10 12|10, 12",
        "3 -|3",
        "- 4|4",
        "1-3, 10-12|1-3, 10-12",
        "29-30|29-30",
        "четни седмици|2, 4, 6, 8, 10, 12, 14",
        "НЕЧЕТНИ|1, 3, 5, 7, 9, 11, 13, 15"
      })
  void week_ranges(String text, String expected) {
    assertThat(WeekRanges.parse(text)).map(WeekSet::ranges).contains(expected);
  }

  @Test
  void invalid_week_ranges_are_empty() {
    assertThat(WeekRanges.parse(null)).isEmpty();
    assertThat(WeekRanges.parse(" ")).isEmpty();
    assertThat(WeekRanges.parse("седмици")).isEmpty();
    assertThat(WeekRanges.parse("15-1")).isEmpty();
    assertThat(WeekRanges.parse("0-3")).isEmpty();
    assertThat(WeekRanges.parse("1-40")).isEmpty();
    assertThat(WeekRanges.parse("1-3, 31")).isEmpty();
    assertThat(WeekRanges.parse("1 четна")).isEmpty();
  }

  @Test
  void group_labels() {
    assertThat(GroupLabels.parse("1а")).contains(new GroupLabels.GroupLabel("1", List.of("а")));
    assertThat(GroupLabels.parse(" 4Б ")).contains(new GroupLabels.GroupLabel("4", List.of("б")));
    assertThat(GroupLabels.parse("2b")).contains(new GroupLabels.GroupLabel("2", List.of("б")));
    assertThat(GroupLabels.parse("3"))
        .contains(new GroupLabels.GroupLabel("3", GroupLabels.DEFAULT_SUBGROUPS));
    assertThat(GroupLabels.parse("аб")).isEmpty();
    assertThat(GroupLabels.parse(null)).isEmpty();
  }

  @Test
  void r11_weekly_membership_blocks_its_interval() {
    PkMembership council =
        new PkMembership()
            .syvet("КАТЕДРЕН СЪВЕТ")
            .dayOfTheWeek("TUESDAY")
            .duration("13:00 - 15:00");
    assertThat(Memberships.weeklyBlock(council))
        .contains(
            new BlockedTime(
                DayOfWeek.TUESDAY, LocalTime.of(13, 0), LocalTime.of(15, 0), "КАТЕДРЕН СЪВЕТ"));
  }

  @Test
  void membership_without_duration_uses_start_time() {
    PkMembership start = new PkMembership().dayOfTheWeek("monday").startTime("17.15");
    BlockedTime block = Memberships.weeklyBlock(start).orElseThrow();
    assertThat(block.from()).isEqualTo(LocalTime.of(17, 15));
    assertThat(block.to()).isEqualTo(LocalTime.of(18, 45));
    assertThat(block.reason()).isEmpty();
  }

  @Test
  void memberships_that_are_not_weekly_or_unreadable_block_nothing() {
    assertThat(
            Memberships.weeklyBlock(new PkMembership().dayOfTheWeek("").duration("09:00 - 17:00")))
        .isEmpty();
    assertThat(Memberships.weeklyBlock(new PkMembership().duration("09:00 - 17:00"))).isEmpty();
    assertThat(
            Memberships.weeklyBlock(
                new PkMembership()
                    .dayOfTheWeek("WEDNESDAY")
                    .duration("09:00 - 17:00")
                    .dates(List.of("2026-09-09"))))
        .isEmpty();
    assertThat(
            Memberships.weeklyBlock(
                new PkMembership().dayOfTheWeek("SOMEDAY").duration("09:00 - 17:00")))
        .isEmpty();
    assertThat(
            Memberships.weeklyBlock(
                new PkMembership().dayOfTheWeek("MONDAY").duration("17:00 - 09:00")))
        .isEmpty();
    assertThat(
            Memberships.weeklyBlock(new PkMembership().dayOfTheWeek("MONDAY").startTime("later")))
        .isEmpty();
    assertThat(Memberships.weeklyBlock(new PkMembership().dayOfTheWeek("MONDAY"))).isEmpty();
    assertThat(
            Memberships.weeklyBlock(
                new PkMembership().dayOfTheWeek("MONDAY").duration("?").startTime("08:00")))
        .map(BlockedTime::to)
        .contains(LocalTime.of(9, 30));
  }

  @Test
  void dated_memberships_become_one_absence_per_date() {
    PkMembership dated =
        new PkMembership()
            .syvet("ДРУГА ЗАЕТОСТ")
            .dayOfTheWeek("WEDNESDAY")
            .duration("09:00 - 17:00")
            .dates(List.of("2026-09-09", " 2026-09-10", "не е дата"));
    assertThat(Memberships.datedAbsences("t", dated))
        .extracting(a -> a.date().toString())
        .containsExactly("2026-09-09", "2026-09-10");
    assertThat(Memberships.datedAbsences("t", dated).getFirst().from())
        .isEqualTo(LocalTime.of(9, 0));
    assertThat(Memberships.datedAbsences("t", dated).getFirst().reason())
        .isEqualTo("ДРУГА ЗАЕТОСТ");
    PkMembership allDay = new PkMembership().dates(List.of("2026-09-15"));
    assertThat(Memberships.datedAbsences("t", allDay).getFirst().to()).isEqualTo(LocalTime.MAX);
    assertThat(Memberships.datedAbsences("t", new PkMembership())).isEmpty();
    assertThat(Memberships.datedAbsences("t", new PkMembership().dates(List.of()))).isEmpty();
  }

  @Test
  void r4_maritime_specialties_match_configured_names_and_prefixes() {
    ImportSettings settings =
        new ImportSettings(15, List.of("Корабоводене", "Корабостроене", " "), 10);
    assertThat(settings.isMaritime("Корабоводене")).isTrue();
    assertThat(settings.isMaritime("Корабостроене и морска техника")).isTrue();
    assertThat(settings.isMaritime("  корабоводене ")).isTrue();
    assertThat(settings.isMaritime("Корабостроенето")).isFalse();
    assertThat(settings.isMaritime("Софтуерни и интернет технологии")).isFalse();
    assertThat(new ImportSettings(15, List.of(), 10).isMaritime("Корабоводене")).isFalse();
  }

  @Test
  void a_note_has_single_spaces_and_a_blank_one_is_none() {
    assertThat(Memberships.note(new PkMembership().zabelejka("  след\n 15:00\u00a0ч. ")))
        .contains("след 15:00 ч.");
    assertThat(Memberships.note(new PkMembership().zabelejka(" \n\u00a0"))).isEmpty();
    assertThat(Memberships.note(new PkMembership())).isEmpty();
  }

  @ParameterizedTest(name = "kind ''{0}'' can be lifted: {1}")
  @CsvSource(
      delimiter = '|',
      quoteCharacter = '"',
      value = {
        "ДРУГА ЗАЕТОСТ (КОМИСИИ)|true",
        "\"  Друга заетост\"|true",
        "КАТЕДРЕН СЪВЕТ|false",
        "СЪВЕТ, ДРУГА ЗАЕТОСТ|false",
        "\"\"|false"
      })
  void only_other_work_can_be_lifted(String kind, boolean liftable) {
    assertThat(WeeklyCommitment.isLiftable(kind)).isEqualTo(liftable);
  }
}
