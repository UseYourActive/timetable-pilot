package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * The key of a group calendar. The public search page computes the same key from the sheet key
 * (`frontend/src/lib/calendarKey.ts`, ticket #45), so these values are pinned in both tests.
 */
class CalendarKeyTest {

  @Test
  void groupKeyIsTheStartOfTheSha256OfTheSheetKey() {
    assertThat(CalendarExporter.groupKey("Изкуствен интелект|2|BULGARIAN|1"))
        .isEqualTo("group-660ffb10d78af34d");
    assertThat(CalendarExporter.groupKey("Изкуствен интелект|2|ENGLISH|1"))
        .isEqualTo("group-78f12cb520aeb5f5");
  }
}
