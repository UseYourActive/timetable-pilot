---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# Export as its own container, driven by an event

## Context and Problem Statement

The annotation lists export as a module, says modules ship as separate containers, and requires the Observer pattern: exporters subscribe to a 'planning finished' event.

## Considered Options

* Export inside the backend, called from REST (today)
* Export inside the backend, observing a CDI event
* Separate export service with its own observers

## Decision Outcome

**Separate export service.** The backend writes a `planning-finished` event to an outbox table in the same transaction as the result. The export service picks it up and fires a CDI event, which the HTML and iCalendar exporters observe independently. No message broker is needed.

### Consequences

* Good: matches the annotation; a new format is one new observer; events survive restarts.
* Bad: a second service to run, and exports appear shortly after solving ends rather than instantly.

## Building the export service (ticket #19)

### How the sheet code is shared

The server keeps `SheetBuilder` and `SheetLayout`: they need the planning and dataset model, and the
server uses them for `listSheets`, the filter options and filtered exports. They are not copied into the
export service. The `Sheet` of the contract (`openapi.yaml`) is the only thing both sides share:

* `timetable-render` is a plain library (no Quarkus, no CDI) that holds the HTML renderer (`render.control.HtmlRenderer`). It renders
  contract `Sheet`s and the contract `TimeGrid`, so it depends on `timetable-api` only.
* The server maps its sheets to the contract (as for `listSheets`) and renders filtered exports with it.
* The export service reads the sheets and the time grid from the server's REST API
  (`GET /api/timetables/{id}/sheets`, `GET /api/time-grid`) and renders the same HTML with the same
  library. The server never calls the export service.

So one layout exists once, and a test checks that the HTML of the sample is byte for byte what the
renderer produced before the move.

### Picking up events

`timetable-export` polls `outbox_event` for `PENDING` `planning-finished` and `exam-planning-finished` rows with
`SELECT … FOR UPDATE SKIP LOCKED`, one row per transaction. A second instance skips the locked row, so
each try of an event happens once. In the same transaction the service fires a CDI `PlanningFinished` event;
every exporter observes it, and the dispatcher calls each one on its own. Each exporter builds and
stores its file in its own transaction (`QuarkusTransaction.requiringNew()`), apart from the claim
transaction that holds the row lock. So an exporter that throws, whose insert the database rejects,
or that marks its transaction rollback-only is rolled back and logged, and the others still store
their files.

An exporter reports its failure to the event (`ExportFailures`) instead of throwing. When all have run:

* none failed: the event is marked `HANDLED`;
* one failed: the event stays `PENDING`, `tries` counts the try and `next_try_at` says when it is due
  again (ticket #541, migration V18). Only due events are claimed, so a newer event is exported
  meanwhile. At the next try every exporter runs again; the writers replace the files already stored;
* the highest number of tries has failed: the event is marked `GIVEN_UP` and never claimed again.

| Setting | Default | Meaning |
| --- | --- | --- |
| `timetable.export.retry.max-tries` | 10 | highest number of tries, the first one included |
| `timetable.export.retry.first-wait` | 10s | wait after the first failure; doubles with every further one |
| `timetable.export.retry.max-wait` | 1h | longest wait between two tries |

With the defaults the last try is about 85 minutes after the first. A try may take 10 minutes
(transaction timeout), so a server that accepts calls but does not answer counts as a failed try too.

One timetable or exam schedule can have several events, because a move by hand writes one too. An event
is not claimed while an older one of the same timetable or exam schedule (#868) is due or in work: with
two instances the slower one could otherwise store the classes or exams from before the move over the
newer files. An older event that waits for its next try blocks nothing, since that try reads what is
saved by then.

### A change by hand announces itself too (ticket #533)

`TimetableStore.saveEdit` writes a `planning-finished` event in the transaction that saves a move, so
the exporters write the HTML and calendar files again; keys and UIDs stay. A preview and a refused move
save nothing and write no event; pins are saved with `savePins`, which writes none, because no file
shows them. `ExamStore.saveEdit` does the same for a moved exam with an `exam-planning-finished` event
(ticket #868).

### Changed dates announce themselves too (ticket #543)

The calendars hold fixed dates, and the part-time sheets shade the free days, so both are old once the
first teaching day, the part-time period or the academic calendar changes. `SettingsStore` and
`CalendarStore` then fire `SettingsChanged`; `ChangedDatesObserver` hears it inside the transaction of
the change and writes one `planning-finished` event for every solved timetable that is a draft or
published. The change and the events are stored together or not at all. Cancelled, failed and unfinished
runs get none. Equal values fire no `SettingsChanged`, so pressing „Запази“ again exports nothing; one
save that changes several dates writes one event per timetable. The UID of a weekly class names its
teaching week, not its date, so a moved term start moves the events that subscribers already have.
Exam calendars are not written again: an exam keeps its date.

### A class that is not held on a date announces itself too (ticket #887)

The calendars show such a class as a cancelled event. Recording or withdrawing it fires
`CancellationsChanged` with the dataset; `ChangedDatesObserver` hears it inside the transaction and
writes one `planning-finished` event for every solved draft and the published timetable of that
dataset, because the record belongs to the dataset and a draft's files are served once it is
published. Record and events are stored together or not at all. A repeated request that changes
nothing fires nothing, and timetables of other datasets get no event.

### Storage

Each exporter stores its result in `export_file` (timetable id, format, media type, content, created
at), unique per timetable and format. `GET /api/timetables/{id}/export` without a filter serves the
stored HTML file when there is one, and renders it live otherwise or when a filter is set. Every
change after the end of the run (a move, other dates, a class recorded as not held on a date or that
record withdrawn) writes an event, so for a timetable with more than one event the stored file counts
only when all of them are `HANDLED`; until then the export is rendered from the saved classes and
dates. The old file is not deleted at the change, because an export that is running at that moment
could store it once more.

The calendar exporter (ticket #40) writes several files per run, so it observes `PlanningFinished`
itself instead of implementing `Exporter`: one iCalendar file per group and per teacher in
`calendar_file` (timetable id, calendar key, name, content, created at; unique per timetable and key;
migration V11), all replaced in its own transaction, so a failure leaves the HTML file alone; the
event is tried again. It reads the first teaching day from `GET /api/settings`. The server serves
`GET /api/calendars/{key}` from the newest published timetable that has the key, which keeps the
subscription address stable across re-publishing.

A new format is one new class in `timetable-export` that observes `PlanningFinished`; no existing class
changes.

### Exam schedules

A solved exam run writes an `exam-planning-finished` row with `exam_schedule_id` set (migration V10).
The service claims it in the same query and with the same lock as `planning-finished`, but fires
`ExamPlanningFinished(eventId, examScheduleId, failures)` instead, so the weekly exporters do not run for it
(ticket #258). `ExamCalendarExporter` observes it and reads `GET /api/exam-schedules/{id}` (for the
session), `GET /api/exam-sessions` (kind and study form of that session) and
`GET /api/exam-schedules/{id}/exams`. It stores one iCalendar file per group string and per examiner
of the placed exams in `exam_calendar_file` (exam schedule id, calendar key, name, content, created
at; unique per schedule and key; migration V15), replaced in its own transaction; a failure is logged
and the event is tried again as described under "Picking up events". The key is `exam-group-` or `exam-teacher-` and the first 16
hex digits of the SHA-256 of `<session kind>|<study form>|<group or examiner>`, the same for every run
of the same kind of session; the UID of an exam is `exam/<sessionId>/<examId>@timetable.tu-varna.bg`.
The calendars share header and `VTIMEZONE` with the weekly ones (`CalendarBuilder.header`).

The server serves them at their own path, `GET /api/exam-calendars/{key}` (ticket #259; key pattern
`^exam-(group|teacher)-[0-9a-f]{16}$`, 400 otherwise), from the newest published exam schedule that
has the key, ties by the newer file (`ExamCalendarFileStore` in `export/control`), and 404
`Няма публикуван календар <key>` when none has it. The address is public, like the weekly one, because
calendar apps subscribe without a token. `GET /api/exam-schedules/{id}/calendars` lists the files of
one run as `CalendarLink`s, groups first, then examiners, each by name, and follows the schedule's
visibility. A separate path keeps `/api/calendars/{key}`, `calendar_file` and their tests unchanged.

The HTML file of an exam schedule is not stored: `GET /api/exam-schedules/{id}/export` (ticket #953)
renders it on request, with or without a filter, and no exporter observes `ExamPlanningFinished` for it.
Laying out a few hundred exams needs no sheets to be built first, and a file that is never stored cannot be
older than a move by hand. The renderer `ExamHtmlRenderer` is in `timetable-render` beside `HtmlRenderer`, so
the export service can use it if a stored file is ever needed. Its input is `ExamDocument`, records of the
library itself and not of the contract: `ScheduledExam` has the groups only as text and does not say which regular
exam a resit belongs to, and both decide the tables. `ExamDocuments` in `exams/control` makes them from the
`ExamSchedule`.
