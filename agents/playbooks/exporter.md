# Playbook: an exporter

Open this when a ticket adds an output format for a solved timetable (HTML, iCalendar, a printable
file) or changes one. The target design is in [ADR 0009](../../docs/decisions/0009-export-service-and-event.md):
a separate export service (`timetable-export`) whose exporters run when a planning run finishes.
The service claims the outbox event, `ExportDispatcher` calls every `Exporter` bean on its own and
`ExportFileWriter` stores each file with its format and timetable id. The server serves the stored file.

## Steps
1. Start from the model every format shares: `SheetBuilder.build(...)` turns a solved `Timetable`
   into `Sheet` records (in `timetable-app/src/main/java/bg/tuvarna/timetable/export/entity/`), and
   `SheetBuilder.filter(...)` applies the same filters as the web view. A new format reads `Sheet`,
   `SheetEntry` and the week set of each entry; it never reads planning entities or the database.
2. Write the format as a pure function from the contract's `Sheet` and `TimeGrid` to text, as
   `HtmlRenderer.render(List<Sheet>, TimeGrid)` in `timetable-render/` does. Pure means unit tests
   need no server and no solver.
3. Add one class in `timetable-export/src/main/java/bg/tuvarna/timetable/export/control/` that
   implements `Exporter` (format, media type, `export(timetableId)`), as `HtmlExporter.java` does.
   It reads the sheets through `ServerClient`. No existing class changes; the dispatcher finds it
   and a failure in it does not stop the others.
4. Dates: a class has teaching weeks, not dates. Week 1 is the Monday-to-Sunday week that holds the
   first teaching day (`SettingsStore.termStart()`); the same arithmetic is in
   `timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/Substitutions.java`. Reuse it,
   do not write a second one. Times come from the grid in `TimeGrid`, in Europe/Sofia.
5. Layout of printed formats follows the official sheet,
   `docs/reference/example-timetable.png`; the rules for it are in `docs/spec.md`.
6. Choose a library only for a real standard (RFC 5545 for iCalendar); record the choice and why on
   the ticket, pin the version in `timetable-export/pom.xml`.
7. Tests: unit tests of the pure function on a small hand-built timetable, plus one component test
   of the exporter on the sample (as `ExportServiceTest`). For a standard format, parse the output with a parser other than
   the writer.

## Commands
```bash
./mvnw -B -ntp -o -q -Pfast -pl timetable-render test -Dtest=HtmlRendererTest
# Without -o: the setup does not download the libraries of this module. `verify` would fail on the coverage of one test
./mvnw -B -ntp -q -pl timetable-export test -Dtest=ExportServiceTest
# The export of the running server, for a short run on the sample
DATASET=$(curl -s -H "Authorization: Bearer $(cat .run/staff-token)" localhost:8095/api/datasets | jq -r '.[0].id')
RUN=$(curl -s -X POST -H "Authorization: Bearer $(cat .run/staff-token)" -H 'Content-Type: application/json' \
  -d "{\"datasetId\":\"$DATASET\",\"timeLimitSeconds\":20}" localhost:8095/api/timetables | jq -r .id)
END=$((SECONDS + 120))   # the loop ends when the run is SOLVED or FAILED, or after 2 minutes
until curl -s -m 10 -H "Authorization: Bearer $(cat .run/staff-token)" localhost:8095/api/timetables/$RUN | jq -e '.status != "SOLVING"' >/dev/null || [ $SECONDS -ge $END ]; do sleep 5; done
curl -sf -w '%{http_code}\n' -H "Authorization: Bearer $(cat .run/staff-token)" "localhost:8095/api/timetables/$RUN/export?course=3" -o .run/export.html
```
Without the token of the setup (`.run/staff-token`) the server shows only published timetables. The
last command prints 200 when it wrote the file; otherwise the run is not `SOLVED`: read `.run/backend.log`.

## Example
The HTML export in the official layout:
- format: `timetable-render/src/main/java/bg/tuvarna/timetable/render/control/HtmlRenderer.java`,
  one static `render(List<Sheet>, TimeGrid)` with its stylesheet as a text block, escaping every value;
- exporter: `timetable-export/src/main/java/bg/tuvarna/timetable/export/control/HtmlExporter.java`;
- shared model: `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/SheetBuilder.java`
  and `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/SheetLayout.java` (which
  cells a class spans, used by the web view as well);
- endpoint: `exportHtml` in `timetable-app/src/main/java/bg/tuvarna/timetable/planning/boundary/TimetablesResource.java`,
  contract `/api/timetables/{timetableId}/export` with `text/html`;
- tests: `timetable-render/src/test/java/bg/tuvarna/timetable/render/control/HtmlRendererTest.java`
  (golden sample), `timetable-export/src/test/java/bg/tuvarna/timetable/outbox/control/ExportServiceTest.java`
  (stored file, failing exporter, two workers),
  `timetable-app/src/test/java/bg/tuvarna/timetable/planning/boundary/HtmlExportTest.java`
  (`text_is_escaped`, `exercises_show_subgroup_subject_and_room_and_even_weeks_are_grey`) and
  `html_export_in_the_official_layout` in
  `timetable-app/src/test/java/bg/tuvarna/timetable/planning/boundary/TimetablesResourceTest.java`.

The HTML export of an exam schedule in the layout of the official exam pages, rendered on request and never stored:
- format: `timetable-render/src/main/java/bg/tuvarna/timetable/render/control/ExamHtmlRenderer.java`, a static
  `render(ExamDocument)`; exams have no sheets, so its input is the library's own
  `timetable-render/src/main/java/bg/tuvarna/timetable/render/entity/ExamDocument.java`;
- mapping: `timetable-app/src/main/java/bg/tuvarna/timetable/exams/control/ExamDocuments.java` (tables, pairs of
  regular exam and resit, order, filters), without CDI, so its test needs no server;
- endpoint: `exportExamHtml` in `timetable-app/src/main/java/bg/tuvarna/timetable/exams/boundary/ExamSchedulesResource.java`;
- tests: `ExamHtmlRendererTest`, `ExamDocumentsTest` (the official sessions with their number of tables and rows) and
  `ExamExportResourceTest`.

## Known mistakes
- Building a second model of the timetable for the new format: the web view, HTML and the new
  format then disagree about groups, streams and biweekly classes. Extend `Sheet` instead.
- Not escaping text: subject names contain `<` and `&` (`Програмни среди <C#>` in the tests).
- Odd and even weeks: even-week classes are grey in the official sheet and appear only on even
  weeks in a calendar. Test every, odd, even and a range such as weeks 1–10.
- Local times without a time zone: a class moves by an hour after the last Sunday of October.
- An id that changes on every export: subscribed calendars add copies instead of updating.
- Formatting in the format class what the sheet already knows (Roman course, specialty abbreviation, short teacher name):
  `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/Names.java` has it.

## Check
`node tools/workspace/check.mjs` runs the format's own test and `ArchitectureTest`. Then restart the
server (`node tools/workspace/setup.mjs --stop`, `node tools/workspace/setup.mjs`), export the sample
with the commands above and open the file next to `docs/reference/example-timetable.png`.
