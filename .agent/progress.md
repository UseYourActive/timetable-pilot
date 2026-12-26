# Progress: #40 iCalendar exporter

## Done (run 1)
- Library: **ical4j 4.5.2** (`org.mnode.ical4j:ical4j`, maintained, ships VTIMEZONE definitions from the tz
  database, so Europe/Sofia carries its DST rules). Test parser: **biweekly 0.6.8** (independent RFC 5545
  parser, test scope). Versions in the parent `pom.xml`. (Still to note on the ticket under "Assumptions".)
- Contract: `SheetEntry.weekNumbers` (optional int array). Server entity `export.entity.SheetEntry` has a
  15th component `weekNumbers` (old 13/14-arg constructors kept); `SheetBuilder` fills it from
  `spec.weeks().weeks()`, `TimetablesResource.entry` maps it.
- Export service (`timetable-export`):
  - `export/entity/TeachingCalendar(termStart, holidays)`: `dateOf(week, day)` (week 1 = Mon–Sun week holding
    termStart), `dates(day, weeks)`, `isTeachingDay` (not before termStart, not a holiday).
  - `export/entity/KnownHolidays.of(year)/around(date)`: Bulgarian fixed holidays, moved to next working day
    when on a weekend (not 1 Nov), Orthodox Easter Fri–Mon.
  - `export/control/CalendarBuilder.build(name, entries, grid, calendar, stamp)`: one VEVENT per date,
    `DTSTART;TZID=Europe/Sofia` local times, VTIMEZONE included, UID `<lessonId>[/<subgroup>]/w<week>@timetable.tu-varna.bg`
    (part-time: `/<date>`), part-time entries use `grid.partTimeHours`.
  - Tests green: `KnownHolidaysTest` (7), `CalendarBuilderTest` (8: every/odd/even/range 1-10, DST 19 vs 26 Oct,
    VTIMEZONE, holidays, part-time, same UID after re-publish, subgroups, bad hour).
- `node tools/workspace/check.mjs` ok.

## Done (run 2)
- `ServerClient.settings()`; `CalendarExporter` (observes `PlanningFinished`, own transaction, failure logged)
  writes one file per group (`group-<16 hex of sha256(sheet.key)>`) and per teacher (`teacher-<id>`) via
  `CalendarFileWriter` (replaces all files of the run). Entries without `weekNumbers` fall back to the
  term's 15 weeks of their parity.
- Server: `V11__calendar_file.sql`, `export/control/CalendarFileRow|Repository|Store`, `export/entity/CalendarFile`,
  contract tag `calendars`: `GET /api/timetables/{id}/calendars` (CalendarLink list) and
  `GET /api/calendars/{calendarKey}` (text/calendar, newest PUBLISHED run with the key; drafts 404; bad key 400),
  implemented in `planning/boundary/CalendarsResource`.
- Tests: `CalendarsResourceTest` (5), `ExportServiceTest` (+3: files per group/teacher parse with biweekly,
  keys stable on re-run, failing calendar export leaves HTML). Export coverage 98.5% line / 93% branch.
- Docs: spec "Calendar files (F12)", ADR 0009 storage note, database.md and flows.md.

## Next (optional follow-ups, not in the criteria)
- Show the calendar links in the web client.

## Assumptions
- Lesson ids are stable between runs of the same dataset, so UIDs stay stable after re-solving/publishing.
- Classes in week 1 on days before the first teaching day are dropped.
- One event per date (no RRULE/RDATE) for best Google/Outlook compatibility; subgroups get their own UID.
- 1 November is free (day of education) but not moved when on a weekend.
- Library choice (for the ticket's "Assumptions"): ical4j 4.5.2 is maintained and ships the tz database's
  VTIMEZONE definitions; biweekly 0.6.8 is the independent test parser.
- The subscription address serves only published timetables; drafts give 404.
- A sheet entry without week numbers (older stored sheets) runs in the 15 term weeks of its parity.
