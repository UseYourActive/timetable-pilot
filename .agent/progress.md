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

## Next
1. `ServerClient.settings()` (GET /api/settings → `Settings`, termStartDate).
2. `CalendarExporter` in `export/control`: observes `PlanningFinished` (own `QuarkusTransaction.requiringNew()`
   + catch, like `ExportDispatcher`), reads sheets + grid + settings, builds one file per group (merge sheets
   with the same `key`; calendar key `group-<first 16 hex of sha256(sheet.key)>`) and per teacher
   (`teacher-<teacherId>`), holidays = `KnownHolidays.around(termStart)` ∪ settings.partTimeHolidays.
   Stores them via a `CalendarFileWriter` (upsert on (timetable_id, calendar_key)).
3. Server: migration `V11__calendar_file.sql` (id, timetable_id FK cascade, calendar_key varchar(100),
   name, content text, created_at, unique(timetable_id, calendar_key)); test mapping `CalendarFileRow` in
   export `src/test` (tests create tables via drop-and-create).
4. Contract + server: `GET /api/calendars/{calendarKey}` (text/calendar, public) serving the file of the
   newest PUBLISHED timetable that has it → stable subscription address across re-publishing; maybe
   `GET /api/timetables/{id}/calendars` listing keys+names+URLs. Component test: publish A, publish B,
   same URL serves B's content.
5. Component test in `ExportServiceTest` for the calendar files; keep export coverage ≥ 90%.
6. Docs: ADR 0009 note (calendar exporter observer + calendar_file), spec F12 iCalendar section,
   data dictionary if needed; regenerate frontend `api/schema.d.ts` if check asks (it passed so far).

## Assumptions
- Lesson ids are stable between runs of the same dataset, so UIDs stay stable after re-solving/publishing.
- Classes in week 1 on days before the first teaching day are dropped.
- One event per date (no RRULE/RDATE) for best Google/Outlook compatibility; subgroups get their own UID.
- 1 November is free (day of education) but not moved when on a weekend.
