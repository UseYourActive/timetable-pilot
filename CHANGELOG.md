# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and Conventional Commits.

## [Unreleased]

### Removed
- Planning no longer looks at buildings: the rule „Смяна на сграда между две поредни занятия“ (`building-change`) is gone from
  the list of rules, from new timetables and from the explanation of existing ones. Scores of timetables made with 0.2.0
  or 0.3.0 are not comparable with those of new ones.

### Before you update
- Remove every `timetable.constraints.building-change.*` line (level or weight) from your own configuration files and `-D`
  options. The server still starts with such a line, but the list of rules fails with „Unknown constraint
  building-change“, and so does planning. The environment variables `TIMETABLE_CONSTRAINTS_BUILDING_CHANGE_LEVEL` and
  `_WEIGHT` have no effect any more and can be removed too.
- The stored score of an existing timetable still contains the points of the removed rule.

## [0.3.0] - 2026-12-31

When a day or a room is closed late, staff can now repair an exam schedule without moving nearly every exam. Everybody can
open an exam schedule in the official layout, to print or publish it.

### Added

**For students, teachers and visitors, without a login**
- Open a published exam schedule in the official layout („Изпити“, „HTML експорт“): whole, or only for the chosen group
  and teacher. It opens in a new tab and is laid out for printing.

**For the planning office**
- Start an exam run from the published schedule or a solved draft of the same session („Изпити“, „Започни от“). Exams
  stay at their date, hour and room, unless that place is no longer allowed or moving them makes the schedule better.
- Read how many exams such a run moved („Преместени изпити: 22 от 438“) before publishing it.
- Open the HTML export of a draft too, to check it before publishing. Exams without a date or room are listed at its end.

### Changed
- The explanation of an exam schedule also lists the preferred times of teachers that were met, marked
  „спазено желание“, so its points add up to the score.
- When a day with an agreed exam date is closed later, a new run is refused with a message in Bulgarian that names every such
  exam and its date.
- Looking up exams by faculty number does less work: the server prepares each published exam schedule once, not at every lookup.

### Known limitations
- „Започни от“ offers only schedules of the same session. A corrected session file makes a new session, which starts from
  an empty schedule; withdraw the published schedule of the old session yourself.
- The HTML export of exams leaves out the stream and the department, because the session data has neither.
- The limitations listed under 0.2.0 still apply.

### Before you update
- No new settings are needed, and the database is updated at the start of the server.
- The new rule that keeps exams in place is on and works only in runs that start from an earlier schedule. To change it or
  switch it off, set the level or weight of `exam-keep-placement` under `timetable.constraints`.

## [0.2.0] - 2026-12-30

Staff can now correct more by hand, say that a class is not held on a date, and make an exam session from the imported
data. Visitors see which classes are not held, and which moved between two timetables of the same import.

### Added

**For students, teachers and visitors, without a login**
- See when the timetable was published and which classes moved since the timetable of the same import published before it,
  each with its earlier day, hour and room.
- See on which dates a class is not held, in „Моят разпис“ and „Разписи“. In a subscribed calendar the class stays on
  that date as a cancelled event whose title starts with „ОТПАДА: “.
- Go back and forward through the chosen filters of the search with the buttons of the browser.
- Reach and scroll a wide timetable with the keyboard.

**For the planning office**
- Mark a class of the published timetable as not held on one date, and take it back („Разписи“, „Отпаднали занятия“).
  After a correction, the records that no longer fit the timetable are listed first.
- Change the room of a class in the grid: „Нова зала“ lists the rooms the class may use, free ones first.
- Continue from the timetable of an older import („Генериране“, „Започни от“), for example after a corrected
  perfokarta. The weekly classes that did not change start where they were; part-time classes are planned again.
- See for each teacher the commitments from the perfokarta with their notes („Преподаватели“, „От перфокартата“), and
  free the hours of one that is only a wish with „Не е заетост“. The next imports keep the decision.
- Make a regular full-time exam session from imported data instead of a file („Изпити“, „Състави от импортирани
  данни“): tick the disciplines that have an exam and correct examiners and numbers of students.
- Move one exam of a draft to another date, hour or room, and see which rules change before saving.
- Plan exams around the weekly timetable published last: no exam in a room that has a class at that time, and, where
  possible, none while an examiner teaches. „Седмичен разпис“ under the exams names the timetable that was used and the
  examiners who could not be compared.
- Three new recommended rules for weekly timetables: no day with a single class for a subgroup, no start at 7:15 after an
  evening that ends at 19:00 or later, and rooms in the same building for classes that follow each other.

**For administrators**
- Correct the type, the seats and the equipment of a room, or close it for new timetables, with
  `PUT /api/rooms/{roomId}`. There is no screen for it yet.
- Find a failed request in the logs by the number („Номер на заявката“) that error messages now show.

### Changed
- The planner searches in a better way: it closes gaps between classes and frees room for part-time classes on purpose.
- „Генериране“ suggests a planning time that fits the number of classes, from 1 minute for a department to 10 minutes for
  the whole university.

### Fixed
- A chosen teacher stays visible in the search when the other filters rule them out.
- When the server refuses a value, the message names the field and its limit in Bulgarian.
- Texts of tables and fields that were still in English are in Bulgarian.
- The alert for a planning run that takes too long stays quiet for every allowed planning time, up to one hour.

### Known limitations
- After a new import, visitors do not see which classes moved since the timetable of the older import. Staff get the
  changed weekly classes with `GET /api/timetables/{timetableId}/changes?against={olderTimetableId}`; there is no screen
  for that list yet.
- Importing the list of students and giving roles to users still have no screen: use
  `PUT /api/datasets/{datasetId}/students` and `PUT /auth/users/{username}/roles/{role}`, or the Keycloak console for roles.
- The page „Изпити“ still offers no calendars; only students who look up their faculty number get those of their group.
- Part-time and resit exam sessions, and wishes of teachers for exams, still need the session file.
- In the data of the whole university, twelve subgroups still have classes that do not fit into the daily limit of their
  programme (#527).

### Before you update
- No new settings are needed, and the database is updated at the start of the server.
- The new rules are on. To change or switch them off, set the level or weight of `single-class-day`, `short-night`,
  `building-change`, `exam-room-weekly-class` and `exam-teacher-weekly-class` under `timetable.constraints`. Scores of new
  timetables are not comparable with those of 0.1.0.
- Exam schedules made with 0.1.0 were not compared with a weekly timetable; generate a new one if you need that.
- Timetables published with 0.1.0 do not show which classes moved; the next publication from the same import does.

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
