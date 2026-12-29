# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and Conventional Commits.

## [Unreleased]

## [0.1.0] - 2026-12-29

The first release. It plans weekly timetables and exam schedules, lets staff correct and publish them, and shows the
published ones to everybody without a login. The application is in Bulgarian.

### Added

**For students, teachers and visitors, without a login**
- Find your own timetable and your exams by faculty number („Моят разпис“), once staff have imported the list of students.
- Search the published timetable by specialty, course, group, teacher, study form, academic year, department and
  faculty, and share the address of a search.
- See one teaching week at a time or the whole term, and the whole week of a teacher in one list.
- Subscribe to the calendar of a group or a teacher in Google Calendar, Outlook or Teams; it follows newly published
  timetables and leaves out the non-teaching days.
- Read the published exam schedules by date, for one group or one teacher („Изпити“).
- Subscribe to the exam calendars of your own group, shown under „Моите изпити“ after looking up your faculty number.

**For the planning office**
- Import the export of the perfokartas (JSON). Notes on the data name what cannot be planned well, such as groups with
  too many hours a week, classes without a fitting room and repeated perfokartas.
- Generate timetables for full-time study (every, odd or even week) and part-time study (on dates between a start and
  an end date), follow the progress and stop early with the best result so far.
- Read which rules a timetable breaks, why, and which classes need a substitute.
- Correct a timetable in the grid: move a class with the mouse or the keyboard, see the effect on the rules before
  saving, undo the last move, pin classes and plan the rest again.
- Enter when each teacher cannot teach, would rather not, or prefers to („Преподаватели“).
- Keep the start of the term, the part-time period and the non-teaching days in one place („Настройки“), with the
  Bulgarian public holidays suggested.
- Plan regular and resit exam sessions from a session file, with a smallest number of days between two exams of a group
  and the wishes of teachers; wishes that could not be kept are listed with the reason.
- Publish a draft after seeing how many classes, teachers and groups change, and withdraw it again.
- Export the sheets in the official layout as HTML.

**For administrators**
- Log in with the roles staff and administrator through Keycloak. Everything except published timetables and exam
  schedules, the planning rules and the term dates needs a login; repeated wrong passwords are limited.
- Set every planning rule to mandatory, recommended or off, with a weight, in the configuration file (`timetable.constraints`);
  „Настройки“ shows the values in use.
- Install the application on one server with HTTPS, a published example, daily backups and automatic updates that
  return to the previous version when an update fails ([guide](docs/operations/server.md)).
- Switch on monitoring with dashboards, alert rules, logs and traces (Compose profile `monitoring`).
- Pull the images `server`, `export`, `auth` and `client` for x86 and ARM, each with a proof of origin and a list of
  its contents.

### Known limitations
- Importing the list of students and giving roles to users have no screen yet: use `PUT /api/datasets/{datasetId}/students`
  and `PUT /auth/users/{username}/roles/{role}`, or the Keycloak console for roles.
- The page „Изпити“ does not offer calendars yet. Teachers, and students who do not look up a faculty number, find the
  addresses of the exam calendars in the answer of `GET /api/exam-schedules/{examScheduleId}/calendars`.
- In the data of the whole university, twelve subgroups have classes that do not fit into the daily limit of their
  programme, so every timetable of that data breaks the rule for daily hours (#527).

### Before you update
Only for those who already ran the application from its source code:
- The API now needs a login. The export service needs `EXPORT_CLIENT_SECRET` and the authentication service
  `AUTH_CLIENT_SECRET`; `node tools/e2e/stack.mjs` hands both over in a local stack, otherwise copy them from the
  Keycloak console into `.env`.
- An existing Keycloak realm is not changed by an update: apply the differences of `keycloak/realm/timetable-realm.json`
  in the console, as `README.md` describes.
- Building needs Java 21 and Node 26.

## Slice 1

### Added
- Import of perfokarta exports (union streams, lecture streams, room/week/group normalization, memberships, optional sport input).
- Full-time weekly timetable generation with Timefold (rules R1–R8, R10–R13), progress, stop, score explanation.
- Sheets in the official layout with filters by teacher, specialty, course, group and free-text search; HTML export.
- React + Material UI frontend with a client generated from the OpenAPI contract.
- Flyway schema and seeded room catalog; jOOQ classes generated from the migrations.
- Unit, ConstraintVerifier, @QuarkusTest component and Testcontainers black-box tests; coverage and mutation gates.
- `scripts/` contract: bootstrap, up, down, run, gen, test, db, doctor, smoke.
