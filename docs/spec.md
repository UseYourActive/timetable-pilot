# Spec: AI timetable generator (pilot)

## Goal
Import the university's perfokarta data, generate a conflict-free weekly timetable with Timefold, and let staff view, search and filter it in a React + Material UI app. Teachers' free-text notes are turned into constraints by an AI model whose prompt is editable.

## Input
- JSON export like `data/ai-sit.json`: `teachers[] → years[] → perfokartas[] → rows[]`, plus `additionalMemberships[]` (councils and other fixed commitments) and `iaudActivities[]`.
- Field meanings: `docs/data-dictionary.md`.
- Sample data: 27 teachers, 49 perfokartas, 646 rows (232 course projects, 201 lectures, 179 labs, 34 seminars), 148 memberships; 605 full-time rows, 41 part-time.
- Known data quirks to handle: rows of one union stream (`unionNumber`) are one lesson; student groups need a composite identity (specialty + course + group); `weeks` ranges like "1-15", "8-15"; room names have many spellings (normalize, including Latin/Cyrillic lookalikes); "Зала на СИТ" means any lab of that department; a row may list several rooms.

## Time grid (source of truth: docs/reference/example-timetable.png)
An academic hour is 45 minutes, followed by a 15-minute break.

| Period | Time | Notes |
| --- | --- | --- |
| 1 | 7:15–9:00 | |
| 2 | 9:15–11:00 | |
| 3 | 11:15–12:45 | 90 minutes, no inner break |
| Lunch | 12:45–13:30 | Always free |
| 4 | 13:30–15:00 | |
| 5 | 15:15–17:00 | |
| 6 | 17:15–19:00 | |
| 7 | 19:15–20:00 | One academic hour |

## Part-time grid (R9; source of truth: docs/reference/example-part-time-im-course-1-week-1.png and the two after it)
Part-time classes are held on calendar dates between a start and an end date chosen by staff, Monday to Saturday. Holidays (such as 07.09.2026, the moved holiday of 6 September) are free and shaded grey. Design: [ADR 0015](decisions/0015-part-time-dated-timeslots.md).

| Block | Time | Academic hours |
| --- | --- | --- |
| Morning | 8:15–11:00 | 3 (hours 2–4) |
| Noon | 11:15–13:00 | 2 (hours 5–6) |
| Break | 13:15–14:00 | always free |
| Afternoon | 14:15–17:00 | 3 (hours 8–10) |
| Evening | 17:15–19:00 | 2 (hours 11–12) |

A part-time class is one 3-hour block unless stated otherwise. A part-time row with weeks "a-b" becomes (b−a+1) sessions; a part-time lecture of one discipline, course and weeks for several specialties is one stream. Part-time groups are the specialty with the suffix " (задочно)" and never share a timetable with full-time groups. A part-time and a full-time class of the same teacher or room on the same weekday at overlapping hours clash only when the date falls in a term week of the full-time class (weeks count from `timetable.term.start-date`); weekly teacher commitments block part-time dates only from that day. A dated absence of the teacher (a commitment with `dates`) blocks the part-time classes of that date at overlapping hours, before the term too; without hours it blocks the whole date (R11). A teacher with more part-time sessions than free blocks in the period, absences taken off, cannot avoid a clash; the violations list names them as the cause.

The period is set on the settings page (saved in `app_setting` as `part-time-start-date`, `part-time-end-date`); without a saved one the defaults `timetable.part-time.{start-date,end-date}` apply (31.08–19.09.2026). Its free days are the non-teaching days of the academic calendar that fall into it (07.09.2026, the moved holiday of 6 September, in the default period). The sheets show one page per week of the period that has classes, a row per date from Monday to Saturday, the holiday shaded. Their columns are labelled as on the official part-time sheets (12:15–13:00, break 13:15–14:00) and the header has no stream cell. The settings page refuses a period with only one date. Part-time classes are not moved by hand.

## Planning rules
| ID | Rule | Kind |
| --- | --- | --- |
| R1 | Full-time study is planned as one repeating week, Monday–Friday, inside the grid | Hard |
| R2 | Class length: every course takes 2 academic hours (changed 2026-12-13 after the official timetables; was "course 4 takes 3"). 2-hour classes start at a period start; 3-hour classes may also start at 8:15 or 14:15. The final year (course 4) has a 10-week term | Hard |
| R3 | Maritime specialties: courses 3–4 take 3 academic hours, courses 1–2 take 2; all their classes finish by week 10 (weeks 11–15 are ship practice) | Hard |
| R4 | Maritime specialties are a configurable list: Корабоводене; Управление на транспорта и опазване чистотата на водните пътища; Корабостроене; Корабни машини и механизми. Match names through config, never hard-coded | Config |
| R5 | No class between 12:45 and 13:30 | Hard |
| R6 | At most 6 academic hours per student group per day, counted per week (odd and even weeks apart). Programmes whose weekly load does not fit into 5 × 6 hours have their own limit per specialty and course in `timetable.daily-hours.limits` (#21; default list: ЕОК 1, ИКТ 1, Изкуствен интелект 1, Корабоводене 4, Топлотехника и инвестиционно проектиране 1, each 7 hours); the explanation names the limit that applied | Hard |
| R7 | No day where a group has lectures only (new university rule; a strong preference, not a must — changed 2026-12-13) | Soft |
| R8 | Sport is a group's last class of the day (a strong preference, not a must — changed 2026-12-13). Only courses 1 and 2 have sport. Sport has no data source yet: support an empty sport input and the rule | Soft |
| R9 | Part-time study is planned between a start and an end date entered in the UI, never on a holiday or a Sunday, in the blocks of the part-time grid (`part-time-period`, `part-time-holiday`, `part-time-block`) | Hard |
| R10 | No conflicts: room, teacher, student group (subgroup), respecting odd/even weeks | Hard |
| R11 | Teachers' fixed commitments (`additionalMemberships`) block their time, and so do the hours staff mark as impossible for a teacher (F6, `teacher-unavailable`). A commitment with dates blocks only the part-time classes of those dates; the weekly classes stay and are listed in „Замествания“ | Hard |
| R12 | Rooms: capacity, type, and multimedia needs (`multimediaPC`, `multimediaLaptop`) | Hard |
| R13 | Minimize gaps for teachers and student groups | Soft |
| R14 | Teacher notes (`zabelejka`, `personalRequests`) become constraints through the AI model (slice 2) | Soft by default |
| R15 | A re-solve keeps classes at the time and room they had in the timetable it started from, unless moving them pays off (F2); weight 10, matches nothing in a fresh run | Soft |
| R16 | Teachers' wishes entered by staff (F6, `teacher-preference`): every hour of a class in an hour marked unwanted, or outside the preferred hours when a teacher has any, counts once; the explanation names the ignored wishes. A teacher without entries is planned as before | Soft |

Course projects (PROEKT) are not placed in the weekly grid in slice 1; keep them in the data and list them separately.

## Exam schedules (F8, F9)
Regular and resit exam sessions are planned by their own solver model: [ADR 0012](decisions/0012-exam-planning-model.md), rules E1–E15 with levels and default weights in [the exam spec](specs/exams/exam-planning.md), synthetic input in `data/synthetic/exam-session-regular.json`. Staff import a session document, generate, read, explain, publish and cancel its schedule through `/api/exam-sessions` and `/api/exam-schedules`, with the same draft, published and cancelled states as weekly timetables; anonymous visitors see only published schedules. Details: [flows](architecture/flows.md#exam-schedules-through-the-api-f8-f13-f14-f15).

In the client the tab „Изпити“ (`frontend/src/pages/ExamsPage.tsx`, #39) serves both roles. Staff choose a session file, check and change its first and last day, the smallest number of days between two exams of a group (one value per session, so full-time and part-time sessions set their own; left empty, the server's configured default for the session's kind applies and nothing is sent) and its days without exams. Dates are typed and shown as ДД.ММ.ГГГГ; a wrong date, range or gap is explained at its field and the import stays disabled until the form is valid. They then generate, follow progress, stop, read the broken rules and ignored wishes (the same list as for weekly runs) and publish or cancel. The schedule is a list by date, in time order with unplaced exams last, filtered per group and per teacher; regular and resit exams carry their own label. Visitors see the published schedules only, without scores or rules.

## Output format (as in the example image)
- One sheet per academic year, semester, course, stream, specialty and group.
- Days down the side, two rows per day (subgroups а and б); lectures span both rows, labs sit in their subgroup's row.
- Lectures show subject, teacher and room; labs and seminars show subject and room.
- Biweekly classes labelled odd or even week; even weeks shaded grey.
- Elective course projects and optional subjects in their own cells; notes under the grid.
- Same layout in the React view and in an HTML export.

## Academic calendar (F6)
One list of non-teaching days (table `non_teaching_day`, ticket #47): each has a name and is a single day or a range from `firstDay` to `lastDay`. Staff edit it on the settings page (`GET`/`PUT /api/non-teaching-days`, staff only); ranges that end before they start, days without a name and overlapping entries are refused, and a refused list leaves the stored one unchanged. Nothing dated falls on these days: part-time classes (their free dates), exams (closed days added to every session's own `nonExamDays`) and calendar files.
- `GET /api/non-teaching-days/public-holidays?year=` offers the Bulgarian public holidays of a year for staff to check and add (Labour Code art. 154): the fixed dates, a fixed holiday on a Saturday or Sunday moved to the next working day that is not already free (not 1 November, a free day of education only), and Orthodox Easter from Friday to Monday. Nothing is stored until staff save the list.
- The migration seeds the public holidays of 2026 and 2027, so the list is there from the start, and moves the part-time free dates saved before.

## Calendar files (F12)
When a run finishes, the export service stores one iCalendar file (RFC 5545, written with ical4j) per group and per teacher (ticket #40).
- Every date of a class is one event; week 1 is the Monday-to-Sunday week that holds the first teaching day (`termStartDate`), and the week set (every, odd, even week or a range) chooses the weeks. Part-time classes use their own date and the part-time hours.
- Times are local `Europe/Sofia` with a `VTIMEZONE` carrying the zone's daylight saving rules, so a class keeps its hour across the last Sunday of October.
- No classes on the non-teaching days of the academic calendar (`nonTeachingDates` of the settings).
- The UID is the class, its subgroup and its week (or date), so publishing again updates an event instead of adding a copy.
- `GET /api/timetables/{id}/calendars` lists the files; `GET /api/calendars/{key}` is the subscription address. The key is `group-` with a hash of the sheet's key, or `teacher-` with the teacher's id, and the address serves the file of the newest published timetable that has it, so it stays the same after re-publishing. Drafts are not served.

## Timetable by faculty number (F10)
Staff upload a list of faculty numbers with their subgroup (format in [data-dictionary.md](data-dictionary.md), ticket #42) with `PUT /api/datasets/{id}/students`; it replaces the whole list and is refused with the line numbers when a number repeats or a subgroup is not in that dataset. Only the number and the subgroup are stored.
- `GET /api/students/{number}/timetable` returns the sheets of the student's group in the newest published timetable that has it, with only the student's subgroup row. Drafts and cancelled timetables are never used.
- An unknown number, a malformed one and one without a published timetable get the same 404 text.
- Every lookup, found or not, counts against a limit per client address (`timetable.students.lookups-per-window`, 30 per `timetable.students.lookup-window`, one minute); more get 429 with `Retry-After`. Behind the web client the address comes from `X-Forwarded-For`, which nginx replaces with the address it sees and the server believes only from private addresses.

## Publication (F2, F14)
A solved timetable is a draft for staff until it is published; a published one can be cancelled, which hides it from the list but keeps it. Publishing a draft cancels the older published timetable of the same dataset. Each step records who (`unknown` until login) and when. States, endpoints and the 409 for a wrong step: [flows](architecture/flows.md#life-of-a-timetable).

## Moving a class by hand (F2, F15)
Staff can move one class of a solved timetable to another day and start hour, another room, or both. The server applies the change to the stored assignments and calculates the score without solving: the answer gives the score before and after, every rule that got better or worse, and the rules broken after the move. A preview only calculates. Saving is allowed for drafts only and needs the version the editor loaded, so the second of two editors gets 409 instead of overwriting the first. Rooms and start times must be among the class's candidates (R1, R12). Details: [flows](architecture/flows.md#moving-a-class-by-hand-f2-f15).

## Pinning and re-solving (F2)
Staff can pin classes of a solved draft; a new run can start from an existing timetable of the same dataset instead of from nothing. Pinned classes never move, even when they break a hard rule (the violation is reported); the other classes start where they are and stay there unless moving them pays off (R15). The new run remembers its source and reports how many classes it moved. Details: [flows](architecture/flows.md#pinning-classes-and-re-solving-f2).

Before publishing a correction, staff can ask which classes differ from another solved timetable of the same dataset (`GET /api/timetables/{id}/changes?against=`): one line per moved (other day, hour, date or room), added (placed only in the new one) or removed (placed only in the old one) class, and how many distinct teachers and whole groups that touches (subgroups а and б of one group count once). A pin alone is no change. Without `against` a re-solve is compared with its source, a fresh run with the published timetable of its dataset; with neither the answer is empty. For a re-solve without hand moves the moved lines equal `moved`.

## UI (React + Material UI)
- Import: upload the perfokarta JSON. The data notes ("Бележки по данните") list reading problems first (among them each perfokarta that is in the file more than once: it is counted once, #542), then input no timetable can satisfy: subgroups with more than 5 days × 6 hours in some week (R6, with the peak week) and classes that no room in the catalogue can take (R12, with the missing need). They are stored with the dataset at import time.
- Generate: start solving, show progress and the final score, explain hard violations. A run is chosen by a click on its row or by its radio button (keyboard). While the datasets load, a bar „Зареждане на данните“ runs along the top of the card and the fields stay in their place, disabled, so the page does not jump when the data comes (D9.2); the Данни select has a fixed width beside the other fields, so a long dataset name is cut off instead of pushing them aside, and a failed load says „Данните не могат да бъдат заредени.“ instead of asking for an import. When starting or stopping a run fails, a Bulgarian sentence says why („Разписът не беше стартиран. …“). The tables scroll inside their cards, so the page fits a phone.
- View: timetable sheets as above.
- Editing in the grid (F2, F15, #31): on a solved draft, staff select a class in a weekly sheet with a click or Enter/Space, then drag it to another cell or move the held place with the arrow keys (← → to the previous or next start the class may use, ↑ ↓ one day; Esc cancels), or choose „Нов ден“ and „Нов начален час“ in the bar above the sheets. Only the start hours of R1 are offered: `GET /api/time-grid` lists them as `classStartHours` (up to 2 hours) and `longClassStartHours` (3 hours or more), and a drop on another hour takes the start of the period that holds it. Each place the class rests on is previewed (`POST /moves` with `preview`, 250 ms after the last step) and the cell where it would start is marked in colour and in words, only on the sheets that hold the class: „✓ Допустимо“ (green), „✕ Нарушава твърдо правило“ (red), when the server refuses the place „✕ Недопустимо място“ with the server's reason in the bar, or, when the preview could not be asked, „? Проверката не успя“ (neutral) with the error in the bar; buttons show a small spinner while their action runs, and the bar is sticky and scrolls inside itself only from `md` up; the bar lists every rule that gets better or worse in words and the broken rules after the move (the violations list). „Запази преместването“ saves; a worse hard rule needs a confirmation with a checkbox first. „Отмени последното“ undoes the last saved move of this session by the opposite move, „Закрепи“ and „Освободи“ pin and unpin the held class (`/pins`), „Генерирай отново“ starts a re-solve from this timetable (`fromTimetableId`). When the server refuses a preview, save, undo, pin or re-solve with 409, because a colleague changed or published the timetable meanwhile, the bar shows the server's reason and the button „Зареди отново“ (#557): it reads the list of timetables and the sheets again and drops the held class and the undo list, which belong to the old version; a timetable published meanwhile is then read-only. When the list cannot be read, the bar says so („Разписът не може да бъде зареден отново. …“) and keeps the button for another try. A published timetable, part-time sheets (dated days) and visitors stay read-only. The whole grid shares one handler per table, so an editable sheet costs no more per cell than a read-only one (Q005).
- Search and filter (F11) by specialty, course, group, study form, academic year, teacher, department and faculty, alone or combined (`GET /api/timetables/{id}/sheets`, `/export`). Department and faculty are those of the teacher (perfokarta `departmentName`, `facultyName`; open question D2) and narrow a sheet to that teacher's classes; study form is `PART_TIME` for dated sheets (R9), else `FULL_TIME`. `GET /api/timetables/{id}/filters` offers only values from the sheets left by the filters already chosen, so each value returns at least one sheet; a combination without results is an empty list. The tab „Разписи“ offers all seven filters as selects (преподавател, специалност, курс, група, форма на обучение shown as „Редовно“/„Задочно“, учебна година, катедра, факултет), each with „Всички“ to clear it; after every change of a filter or of the free text it asks `/filters` again with the same query as `/sheets` and offers only the values it returns. A chosen value that the new answer no longer has, the teacher included, stays chosen and offered, so the user sees why nothing is found and can clear it. A progress bar shows while `/sheets` or `/filters` loads, and a failed call shows a Bulgarian message. The HTML export carries the same filters; the button loads it with the user's login (so staff can check a draft before publishing) and opens it in a new tab as a `blob:` URL; while it loads, the button is disabled with a spinner and the new tab says „Зареждане на експорта…“; a failed load closes the tab and shows a Bulgarian alert in the filter card.
- Public search (F10–F12, ticket #45): the start page („Моят разпис“, `#search`, also the page without a hash) searches the newest published timetable. A visitor enters the faculty number (`GET /api/students/{number}/timetable`; a 404 says that nothing was found and points to the filters, a 429 asks to wait) or chooses specialty, course, group, teacher, study form, academic year, faculty and department. The filters are kept in the query string (`?specialty=…&course=2#search`), so the link opens the same result; the faculty number never is, so it stays out of the history and of shared links. After a successful lookup by number the sentence with the count of timetables gets the focus, is announced to screen readers (`role="status"`) and jumps to the top of the screen without smooth scrolling, so the timetable is seen at once on every screen size; a failed lookup and a filter change leave the page where it is, also when they remove a timetable found before. Below the `md` width (900 px) a sheet is a list per day, above it the official grid. Each sheet has its group's calendar (found by its key `group-` + the first 16 hex digits of the SHA-256 of the sheet key, as `CalendarExporter.groupKey` makes it and `frontend/src/lib/calendarKey.ts` repeats it; names are not unique, because they leave out the language and the part-time week), a teacher filter also that teacher's calendar: the full address, „Копирай адреса“, a `webcal:` link and steps for Google Calendar, Outlook and Teams, with the note that programs refresh after hours.
- Settings: part-time start and end dates; the AI prompt (slice 2). Below them the planning rules (F3, #32), read-only from `GET /api/constraints` (public): every weekly and exam rule with its spec id, description, level and weight from `timetable.constraints`, grouped into mandatory, recommended and off, and marked „променено“ where the level or weight differs from the default (the level in `Rule`/`ExamRule`, weight 1). The values are changed only in the configuration file.
- Преподаватели (F6): staff choose a teacher and paint the hours of the week. While the hours differ from the stored ones (compared as a set, so an hour painted and removed again is no change), „Има незаписани промени“ stands next to „Запази“. Choosing another teacher, another tab or „Изход“ then opens a dialog (#565, `frontend/src/components/UnsavedDialog.tsx`): „Остани“ (also Esc) keeps teacher and hours, „Откажи промените“ goes on without a request, „Запиши“ stores the hours and goes on; when saving fails, the page stays with its hours and the error. Closing or reloading the window brings up the question of the browser. When the session expires, the unsaved hours wait behind the login. Nothing is saved by itself.
- Login (F14): visitors open the client without an account and see only the tabs „Моят разпис“ (the public search) and „Разписи“ with the published timetables. Staff and admin log in („Вход“) and get the tabs „Генериране“, „Импорт“, „Преподаватели“ (teacher availability and preferences) and „Настройки“, the state of each timetable (чернова, публикуван, отменен) and the buttons „Публикувай“ and „Отмени публикуването“, each with a confirmation. The publish confirmation of a weekly draft (#184, `frontend/src/components/ChangeSummary.tsx`) asks `GET /api/timetables/{id}/changes` without `against` when it opens and shows one plain-text line „N занятия се променят за M преподаватели и K групи“ (singular „1 занятие се променя за 1 преподавател и 1 група“, „Нито едно занятие не се променя.“ for zero) and the creation time of the timetable it is compared with; with nothing to compare with it says that this is the first published timetable of the dataset. While it loads a spinner shows, and a failed request shows a warning; publishing stays possible in both cases. Exam schedules and runs that are not drafts send no such request. The page is kept in the address (`#generate`); a staff page opened without login, or a session that ended, shows the login and returns to that page.

## Plan
Slice 1 is done. The rest follows the milestones in GitHub issues and `annotation.md`.

## Runtime
The application runs locally only: `scripts/run.ps1` with Postgres through Quarkus Dev Services (or a local Postgres). No AWS, cloud, Kubernetes or deployment pipeline. The blueprint's environment, OpenTofu, Helm, Kargo and cloud observability sections do not apply to this pilot.
