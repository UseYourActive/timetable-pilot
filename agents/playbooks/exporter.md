# Playbook: an exporter

Open this when a ticket adds an output format for a solved timetable (HTML, iCalendar, a printable
file) or changes one. The target design is in [ADR 0009](../../docs/decisions/0009-export-service-and-event.md):
a separate export service whose exporters observe a "planning finished" event. Until that service
exists (#19), export runs inside the server. This is open work: the steps give the direction, the
ticket and the ADR decide the details.

## Steps
1. Start from the model every format shares: `SheetBuilder.build(...)` turns a solved `Timetable`
   into `Sheet` records (in `timetable-app/src/main/java/bg/tuvarna/timetable/export/entity/`), and
   `SheetBuilder.filter(...)` applies the same filters as the web view. A new format reads `Sheet`,
   `SheetEntry` and the week set of each entry; it never reads planning entities or the database.
2. Write the format as one class in `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/`
   with a pure function from sheets to text or bytes, as `HtmlRenderer.render(List<Sheet>)` does.
   Pure means unit tests need no server and no solver.
3. Once ADR 0009 is built, the class also observes the planning-finished event and stores its file;
   one failing exporter must not stop the others. Before that, serve it from an endpoint (the REST
   endpoint playbook, `agents/playbooks/rest-endpoint.md`) with its media type in the contract.
4. Dates: a class has teaching weeks, not dates. Week 1 is the Monday-to-Sunday week that holds the
   first teaching day (`SettingsStore.termStart()`); the same arithmetic is in
   `timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/Substitutions.java`. Reuse it,
   do not write a second one. Times come from the grid in `TimeGrid`, in Europe/Sofia.
5. Layout of printed formats follows the official sheet,
   `docs/reference/example-timetable.png`; the rules for it are in `docs/spec.md`.
6. Choose a library only for a real standard (RFC 5545 for iCalendar); record the choice and why on
   the ticket, pin the version in `timetable-app/pom.xml`.
7. Tests: unit tests of the pure function on a small hand-built timetable, plus one component test
   of the endpoint on the sample. For a standard format, parse the output with a parser other than
   the writer.

## Commands
```bash
./mvnw -B -ntp -o -q -Pfast -pl timetable-app test -Dtest=HtmlRendererTest,SheetsTest
# The export of the running server, for the sample
RUN=$(curl -s localhost:8095/api/timetables | jq -r '.[0].id')
curl -s "localhost:8095/api/timetables/$RUN/export?course=3" -o export.html
```
No run yet? Start one as in the planning rule playbook (`agents/playbooks/planning-rule.md`, Commands).

## Example
The HTML export in the official layout:
- format: `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/HtmlRenderer.java`,
  one static `render(List<Sheet>)` with its stylesheet as a text block, escaping every value;
- shared model: `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/SheetBuilder.java`
  and `timetable-app/src/main/java/bg/tuvarna/timetable/export/control/SheetLayout.java` (which
  cells a class spans, used by the web view as well);
- endpoint: `exportHtml` in `timetable-app/src/main/java/bg/tuvarna/timetable/planning/boundary/TimetablesResource.java`,
  contract `/api/timetables/{timetableId}/export` with `text/html`;
- tests: `timetable-app/src/test/java/bg/tuvarna/timetable/export/control/HtmlRendererTest.java`
  (`text_is_escaped`, `exercises_show_subgroup_subject_and_room_and_even_weeks_are_grey`) and
  `html_export_in_the_official_layout` in
  `timetable-app/src/test/java/bg/tuvarna/timetable/planning/boundary/TimetablesResourceTest.java`.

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
with the `curl` above and open the file next to `docs/reference/example-timetable.png`.
