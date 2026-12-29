package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.export.entity.CalendarFile;
import biweekly.component.VEvent;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * The calendar files of a joined class whose groups have terms of different length (ticket #529).
 */
class CalendarExporterTest {

  private static final UUID TIMETABLE = UUID.randomUUID();
  private static final LocalDate WEEK_10 = LocalDate.of(2026, 11, 16);
  private static final LocalDate WEEK_15 = LocalDate.of(2026, 12, 21);

  private final Sheet maritime = sheet("Корабоводене|2|BULGARIAN|1", "КВ", 10);
  private final Sheet other = sheet("Логистика|2|BULGARIAN|1", "ЛВТ", 15);

  @Test
  void each_group_has_events_until_its_own_term_ends() {
    List<CalendarFile> files = files(maritime, other);

    assertThat(dates(files, CalendarExporter.groupKey(maritime.getKey())))
        .hasSize(10)
        .endsWith(WEEK_10);
    assertThat(dates(files, CalendarExporter.groupKey(other.getKey())))
        .hasSize(15)
        .endsWith(WEEK_15);
  }

  @Test
  void the_teacher_keeps_every_week_whichever_sheet_comes_first() {
    assertThat(dates(files(maritime, other), "teacher-t1")).hasSize(15).endsWith(WEEK_15);
    assertThat(dates(files(other, maritime), "teacher-t1")).hasSize(15).endsWith(WEEK_15);
  }

  @Test
  void a_marked_date_is_cancelled_for_the_teacher_and_the_group_that_has_it() {
    LocalDate week12 = LocalDate.of(2026, 11, 30);
    List<CalendarFile> before = files(maritime, other);
    other.getEntries().getFirst().cancelledDates(List.of(week12));

    for (List<CalendarFile> files : List.of(files(maritime, other), files(other, maritime))) {
      assertThat(cancelled(files, CalendarExporter.groupKey(maritime.getKey()))).isEmpty();
      assertThat(cancelled(files, CalendarExporter.groupKey(other.getKey())))
          .containsExactly(week12);
      assertThat(cancelled(files, "teacher-t1")).containsExactly(week12);
      for (CalendarFile file : before) {
        assertThat(uids(files, file.key())).isEqualTo(uids(before, file.key()));
      }
    }

    other.getEntries().getFirst().cancelledDates(null);
    List<CalendarFile> withdrawn = files(maritime, other);
    for (CalendarFile file : before) {
      assertThat(cancelled(withdrawn, file.key())).isEmpty();
      assertThat(uids(withdrawn, file.key())).isEqualTo(uids(before, file.key()));
    }
  }

  private static List<LocalDate> cancelled(List<CalendarFile> files, String key) {
    return events(files, key).stream()
        .filter(event -> event.getStatus() != null && event.getStatus().isCancelled())
        .map(event -> CalendarBuilderTest.local(event).toLocalDate())
        .toList();
  }

  private static List<String> uids(List<CalendarFile> files, String key) {
    return events(files, key).stream().map(event -> event.getUid().getValue()).toList();
  }

  private static List<CalendarFile> files(Sheet... sheets) {
    ServerClient server = mock(ServerClient.class);
    when(server.settings())
        .thenReturn(new Settings().termStartDate(CalendarBuilderTest.TERM_START));
    when(server.sheets(TIMETABLE)).thenReturn(List.of(sheets));
    when(server.timeGrid()).thenReturn(CalendarBuilderTest.grid());
    return new CalendarExporter(server, mock(CalendarFileWriter.class), mock(ExportMetrics.class))
        .files(TIMETABLE);
  }

  private static List<LocalDate> dates(List<CalendarFile> files, String key) {
    return events(files, key).stream()
        .map(event -> CalendarBuilderTest.local(event).toLocalDate())
        .toList();
  }

  private static List<VEvent> events(List<CalendarFile> files, String key) {
    String content =
        files.stream().filter(file -> file.key().equals(key)).findFirst().orElseThrow().content();
    return CalendarBuilderTest.parse(content).getEvents();
  }

  private static Sheet sheet(String key, String code, int lastWeek) {
    SheetEntry entry =
        CalendarBuilderTest.entry("joined", "MONDAY", 1, CalendarBuilderTest.weeks(1, lastWeek, 1));
    return new Sheet().key(key).specialtyShort(code).course(2).group("1").entries(List.of(entry));
  }
}
