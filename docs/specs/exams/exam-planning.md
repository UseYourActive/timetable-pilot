# Feature spec: exam planning model

Ticket: #33 (model). Built by #34 (generate), #36 (teacher preferences), #37 (API and storage),
#39 (screens). Decision: [ADR 0012](../../decisions/0012-exam-planning-model.md). Annotation: F8, F9,
with F3 (levels and weights) and F15 (explanation).

The defaults follow the official schedules of winter 2026/2027: see the
[exam findings](../../reference/exam-findings.md). What they do not answer is in the
[open questions](../../open-questions.md). Official input: `data/umo/exams/exams.json`; the small example is synthetic.

## Terms

| Term | Meaning |
| --- | --- |
| Session | One exam period: kind (`REGULAR` or `RESIT`), study form (`FULL_TIME` or `PART_TIME`), academic year, semester, first and last day |
| Exam day | A session date on an allowed weekday that is not a non-teaching day |
| Slot | Exam day × start time (default 09:00, 11:00 and 13:00) |
| Exam | One sitting of one discipline for a set of student groups, with examiners, students, form, duration and room type. Planned: `slot` and `room` |
| Sitting group | Several exams with the same `sitting` id: one exam split over rooms; they share a slot |
| Group | Weekly group identity: specialty, course, language, group (subgroup omitted = whole group) |
| Gap | Calendar days between the dates of two exams: Monday and Thursday have a gap of 3 |

## Input (`ExamSessionInput`, JSON)

Example: [`data/synthetic/exam-session-regular.json`](../../../data/synthetic/exam-session-regular.json).

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `synthetic` | boolean | `false` | `true` marks invented data; the UI shows a banner |
| `session.kind` | `REGULAR` \| `RESIT` | — | required |
| `session.studyForm` | `FULL_TIME` \| `PART_TIME` | — | required; one session plans one study form |
| `session.academicYear`, `session.semester` | int, `ZIMEN` \| `LETEN` | — | as in the perfokarta |
| `session.firstDay`, `session.lastDay` | ISO date | — | inclusive; `firstDay ≤ lastDay` |
| `session.weekdays` | list of `MONDAY`… | Mon–Sat | allowed exam weekdays |
| `session.startTimes` | list of `HH:mm` | `09:00`, `11:00`, `13:00` | slot starts |
| `session.minDaysBetween` | int ≥ 1 | see table below | overrides the configured default for this session |
| `nonExamDays[]` | ISO dates | `[]` | holidays and other closed days |
| `exams[].id` | string | — | stable, unique in the document |
| `exams[].discipline` | string | — | name as in the perfokarta |
| `exams[].groups[]` | `{specialty, course, language, group, subgroup?}` | — | at least one, except in a full-time resit session |
| `exams[].examiners[]` | teacher names | — | at least one; all are busy for the whole exam |
| `exams[].students` | int ≥ 1 | — | expected sitters; resits are usually smaller |
| `exams[].form` | `WRITTEN` \| `ORAL` \| `PRACTICAL` | `WRITTEN` | |
| `exams[].durationHours` | int 1–6 | 2 | academic hours (45 min + 15 min break) |
| `exams[].roomType` | `LECTURE_HALL` \| `SEMINAR_ROOM` \| `COMPUTER_LAB` | `LECTURE_HALL` | as the room catalog |
| `exams[].rooms[]` | room ids | any room of the type | allowed rooms, alternatives |
| `exams[].sitting` | string | the exam's own id | exams sharing it are one sitting in several rooms |
| `exams[].fixed` | `{date, start, room?}` | none | a slot agreed in advance; pinned |
| `teacherPreferences[]` | `{teacher, kind, dates?, weekdays?, from?, to?, note?}` | `[]` | `kind`: `PREFERRED`, `UNWANTED`, `UNAVAILABLE`. Missing `dates` and `weekdays` = every exam day; missing `from`/`to` = whole day |

Validation (rejected with a problem detail, #37): unknown enum values, `firstDay > lastDay`, a session of more than
366 days, both ends counted (#540, checked on import only, so a stored one still opens), no exam
day in the session, duplicate exam ids, an exam with no examiner, or with no group outside a full-time resit session, a start time with no room
for `durationHours` before 20:00, a fixed slot outside the session (the answer is in Bulgarian and names every such exam with its date, #951). The import also refuses names that lead nowhere (#532):
a `fixed.room` that is not in the room catalog or is shared by several classes, so no exam can take it, or that is closed (#891), and a
`resitOf` that names no exam of the document, or the exam itself. The answer names every such exam and value.
Sessions stored before this check still open and can be planned. When the `fixed.room` of a stored session was closed
after the import, a new run keeps the agreed date and hour and gives the exam an open room. New runs use no closed room, also
when `rooms[]` lists only closed ones; stored schedules keep their exams in a room that was closed or corrected. A stored session with an exam that cannot end by
20:00 (#539) and its solved schedules still open too, but a new run of it is refused with the same message. A wish of a teacher who examines nothing in the
session does not stop the import; it is listed with the ignored wishes of the schedule.

## Proposed exams

`GET /api/datasets/{datasetId}/exam-proposal?semester=ZIMEN|LETEN` (staff and admin, #883) proposes the `exams` of a
full-time regular session from an imported dataset, so staff do not write them by hand. It stores nothing.

* Only full-time classes of type `LECTURE` in the asked semester count; of several academic years only the newest one,
  which `academicYear` names (2026 for 2026/2027). Without lectures `exams` is empty and `academicYear` is left out.
* One exam per specialty, course, language, group and discipline name. It is always for the whole group, also when the
  lecture names one subgroup. A lecture for several groups gives one exam for each.
* `examiners` are the different teachers of these lectures, by name; `students` is 30 (confirmed by the author, question E3). All other
  fields are left out, so the defaults of the import apply: 2 hours, any room.
* The order is specialty, course, language, group (2 before 10), discipline. The ids (`exam-1`, `exam-2`, ...) follow
  it, so the same dataset always gives the same answer.

In the client staff choose from this list on the tab „Изпити“, card „Нова изпитна сесия“, button „Състави от импортирани
данни“ (`ExamProposalPicker`, `ExamProposalTable`, #884). Nothing is ticked at first; only the ticked exams, with the
corrected examiners and students, are sent to `POST /api/exam-sessions` as a `REGULAR` `FULL_TIME` session with the
semester and academic year of the proposal. Ticks are not stored: they are lost when staff leave the page or choose another dataset or semester.

Limits: the perfokarta does not say how a discipline is assessed, so the list also has disciplines without an exam
(`data/ai-sit.json`: 104 exams of 45 disciplines, of which 21 have an official exam under the same name). Names are
compared as written. Shared sittings, part-time studies, resits and wishes of teachers stay in the session file.

## Time grid

* Slots exist only on exam days, so weekends (unless allowed), non-teaching days and dates outside
  the session can never be chosen (rule E1 is structural).
* Which calendar counts (#534): the import and a new run use the non-teaching days of the academic calendar at that
  moment. A solved schedule keeps the dates, starts and rooms it was solved with: reading it (exams, violations,
  status, a student's exams) uses its stored placements and the session document only, so a non-teaching day added later
  changes nothing in it. To move its exams off such a day, staff start a new run from the old schedule with
  „Започни от“ on the tab „Изпити“ and publish it (see [below](#starting-from-an-earlier-schedule), #952); the other exams then
  mostly stay where they are. An agreed date (E10) on such a day refuses every new run, because the solver may not change an agreement:
  the 400 names all these exams, and staff correct the dates in the session file and import it again.
  The import creates a new session: its schedule can only start from „Празен график“, so the other exams may move too, and
  publishing it does not cancel the published schedule of the old session, which staff cancel themselves. The reasons for ignored
  wishes never name a day that is non-teaching today as the better one.
* An exam occupies `[start, start + durationHours × 45 min + (durationHours − 1) × 15 min)`. Two exams
  overlap when they share a date and their ranges intersect.
* Default minimum gap between two exams of the same group:

| Study form | Regular session | Resit session |
| --- | --- | --- |
| Full-time | 4 days | 1 day |
| Part-time | 4 days | 1 day |

Configured as `timetable.exams.min-days-between.<full-time|part-time>.<regular|resit>`; a session's
`minDaysBetween` overrides it. A gap of 1 means "not on the same day".
In the official schedules 98.6% of the full-time and 94% of the part-time gaps are 4 days or more.

### Resit sessions of full-time students

They are published per teacher: one date, hour and room for all exams of that teacher. The input therefore has one
exam entry per teacher, without groups, and rules E2, E3 and E13 do not apply to it. Part-time resits are planned per
group like regular exams, and always after the regular exam.

## Rules, levels and default weights

Levels and weights are configured like weekly rules (`timetable.constraints.<id>.level|weight`,
levels `HARD`, `SOFT`, `OFF`). Hard penalties count the size of the breach (missing days, missing
seats); soft penalties are multiplied by the weight.

| ID | Rule id | Rule | Default level | Default weight | Penalty unit |
| --- | --- | --- | --- | --- | --- |
| E1 | — (grid) | Exams only on exam days of the session, at a start time, ending by 20:00 | structural | — | — |
| E2 | `exam-group-same-day` | A group has at most one exam per day | HARD | 1 | each pair |
| E3 | `exam-min-days-between` | Two exams of a group are at least `minDaysBetween` days apart (F8) | HARD | 1 | missing days per pair |
| E4 | `exam-teacher-conflict` | An examiner is never in two overlapping exams | HARD | 1 | overlapping minutes ÷ 15 |
| E5 | `exam-room-conflict` | A room holds one exam at a time | HARD | 1 | overlapping minutes ÷ 15 |
| E6 | `exam-room-capacity` | The room seats the exam's students | HARD | 1 | missing seats |
| E7 | `exam-room-type` | The room has the required type and is one of `rooms[]` when given | HARD | 1 | each exam |
| E8 | `exam-teacher-unavailable` | No exam when an examiner is `UNAVAILABLE` (F9) | HARD | 1 | each sitting × broken wish |
| E9 | `exam-sittings-together` | Exams of one sitting share date and start time, in different rooms | HARD | 1 | each pair |
| E10 | `exam-fixed-slot` | A fixed exam keeps its agreed slot (and room when given) | HARD (pinned) | — | — |
| E11 | `exam-teacher-unwanted` | Avoid times an examiner marked `UNWANTED` (F9) | SOFT | 10 | each sitting × broken wish |
| E12 | `exam-teacher-preferred` | Prefer times an examiner marked `PREFERRED`: a sitting inside one of them is rewarded (F9, #36) | SOFT (reward) | 5 | each sitting × examiner |
| E13 | `exam-spread` | Spread a group's exams: penalise each day a pair is closer than `minDaysBetween + 2` | SOFT | 2 | days short per pair |
| E14 | `exam-teacher-daily-load` | An examiner has at most one exam per day | SOFT | 3 | each extra exam |
| E15 | `exam-early-finish` | Prefer earlier exam days, so the last days stay free for rescheduling | SOFT | 1 | exam day index |
| E16 | `exam-resit-after-regular` | A resit (`kind: RESIT`, `resitOf`) planned with its regular exam comes on a later day | HARD | 1 | days too early, plus 1 |
| E17 | `exam-room-weekly-class` | The room of an exam has no weekly class at that time (#902) | HARD | 1 | overlapping minutes ÷ 15, rounded up, per exam and class |
| E18 | `exam-teacher-weekly-class` | An examiner does not teach at that time (#902) | SOFT | 20 | each sitting × class |
| E19 | `exam-keep-placement` | An exam stays at the date, hour and room it started from (#950) | SOFT | 2 | each exam that left any of them |

Notes:

* E2 and E3 apply to groups that share students: the same group, or a whole group and one of its
  subgroups. Exams of one sitting are one exam for these rules.
* A pair that breaks E2 also breaks E3; the explanation lists both. When `minDaysBetween` is 1 they
  coincide and E3 adds nothing.
* Teacher wishes (#36): an exam meets a `PREFERRED` time when it runs wholly inside it, and breaks
  an `UNWANTED` or `UNAVAILABLE` time when it overlaps it. A sitting in several rooms counts once.
  E11 and E12 are soft, so no wish outweighs a hard rule. E12 rewards rather than penalises (the
  ticket asks for one rule that rewards and one that penalises); with one examiner both give the
  same order of schedules.
* The explanation (`GET /api/exam-schedules/{examScheduleId}/ignored-wishes`, staff only and only for a solved run, #550;
  `ExamService.ignoredPreferences`, `PreferenceExplainer`) lists every wish the
  schedule does not meet and why: the slot was agreed in advance (E10), no slot of the session meets
  it, the best slot that meets it breaks a hard rule or costs more by softer rules (named), the
  solver missed a better slot within its time limit, or the teacher has no exam in this session (#532). Staff see the
  list on the tab „Изпити“ below the exams under „Неспазени желания на преподаватели“ once the chosen run is solved, with a warning that
  names the teachers without an exam (#551). Met preferred times are not
  ignored wishes: `GET .../violations` lists them last, as E12 with `reward: true` and positive points, so that its entries
  add up to the score (#951). The client shows them as „спазено желание“, not as a broken rule.
* Working out the reasons takes almost a second per wish on a real session, so it stops after
  `timetable.exams.ignored-wishes.time-limit` (default `PT10S`, checked before each wish) or 50 wishes. The wishes left are
  still listed, with the reason that they were not checked (#550).
* Planned, not built in #36: E8 also uses dated `additionalMemberships` from the perfokarta when a dataset is linked to the
  session (assumption, #36).
* E15 is a tie-breaker, kept far below the other soft weights. Not built in #34: it pulls exams
  together and works against E13; it can be added when staff ask for it.
* E16 lets one plan hold regular exams and their resits (the part-time session). The gap between a
  resit and any other exam of the group is the resit gap.
* Minimum gaps are set per study form and kind:
  `timetable.exams.min-days-between.<full-time|part-time>.<regular|resit>` (defaults 4 and 1);
  `session.minDaysBetween` overrides them for one session.

## Weekly classes on exam days

Part-time exams are held during the term, while the classes of the full-time students go on. For E17 and E18 the problem
holds one fact `WeeklyClass` per class and exam day: start, end, room, discipline, type, the teacher's name and the
examiners of the session who are that teacher. `WeeklyClasses.of(timetable, termStart, session)` makes them from a solved
weekly timetable (#902).

* **Which timetable (#903):** a new run takes the weekly timetable published last, of whatever import, also when it was
  created earlier than another one. Drafts and cancelled timetables never count, and staff cannot choose another one. One
  term start is stored for the whole application, so the timetable is taken to belong to that term. The import of a session
  reads no timetable.
* **A stored schedule keeps it (#903):** the run stores the id of the timetable, the name of its import, the time of its
  publication, the classes held on the exam days and the examiners who were not checked. Reading the schedule, its violations,
  the ignored wishes and a move by hand all use these classes, so cancelling the timetable, publishing another one or a
  new term start changes nothing. To plan around a newer timetable, staff start a new run.
* **What staff see (#903):** `GET /api/exam-schedules/{examScheduleId}/weekly-check` (staff and admin, in every state of the run) gives
  `state`, the timetable, the number of different classes and `uncheckedExaminers`, sorted by name. `CHECKED`: planned
  around at least one class. `NO_CLASSES`: the timetable has none on an exam day, as in January. `NO_TIMETABLE`: none was
  published. `NOT_RECORDED`: the run is older than this record; it is read without weekly classes, as before.
* **Where staff read it (#904):** the section „Седмичен разпис“ (`WeeklyCheck`) under the exams of the chosen run on the tab
  „Изпити“, also while it is solving, but not for a failed run. It has one sentence per state and warns how many examiners
  were not checked; „Покажи имената“ lists the names that fit several teachers apart from those that were not found.
  The client asks once per run. Visitors neither see the section nor ask.

* Only the exam days of the session count, and only classes with a time and a room.
* A weekly class is held on a date when the weekday fits and its weeks contain the teaching week of the date (week 1 is
  the Monday-to-Sunday week of the term start). Dates before the term or after the last week of the class give nothing, so
  a session after the term has no such facts and keeps its score.
* A part-time class is held on its own date only, inside or outside the term, with the hours of the part-time grid.
* E17 waits for the room; E18 counts from the slot alone, and a sitting in several rooms once. An exam fixed in an
  occupied room (E10) stays there and E17 reports it.

Exams name examiners with titles and initials, perfokartas name teachers in full. `ExaminerNames` compares them without
upper and lower case and without the leading words that begin with a small letter („гл.ас.“, „д-р“):

1. The same whole name wins, so „Св. Димитрова“ is not „С. Димитрова“ when both teach.
2. Otherwise the last names must be equal and the first names must fit: the same word, or an initial that is the beginning
   of the other („Св.“ fits „СВЕТЛАНА“). Middle names are compared in the same way when both names have one. Two full
   first names that differ are two people.
3. Nobody fits: the examiner is `NOT_FOUND`. Several teachers fit: `AMBIGUOUS`, and none of them is counted. Both are
   listed once in `WeeklyClasses.unchecked`; a name without a first name fits only the same name.

E18 is soft because a name with an initial can be the wrong person. It costs twice an unwanted hour, because an own class
is more than a wish.

## Starting from an earlier schedule

A fresh run knows nothing of an older schedule, so one day closed late gives almost every exam another date. The solver
can start from the stored places of an earlier schedule of the same session instead (#950). Staff ask for it with the
optional `fromExamScheduleId` of `POST /api/exam-schedules` (#951), in the client with „Започни от“ on the tab „Изпити“ (#952).

When a day is closed late, staff:

1. add the day under „Настройки“;
2. choose on „Изпити“ the session and in „Започни от“ its published schedule, and press „Генерирай“;
3. read in the solved run „Преместени изпити: N от M“ (`moved` and `exams` of the run) and the broken rules, and publish it.

The field offers the published schedule and the solved drafts of the chosen session (`startSchedules` in
`frontend/src/lib/exams.ts`); the server also accepts a cancelled one, which the client leaves out. Visitors see neither
the field nor the number.

| Source | Answer |
| --- | --- |
| A solved schedule of the same session: draft, published or cancelled | 202 with `sourceExamScheduleId`; the source is not changed |
| Unknown (or the session is unknown) | 404, naming which one |
| Of another session | 400 |
| Still solving, or failed | 409 |

The checks run in this order, and a refused start stores nothing. The run uses the places the source has when it starts, also
when an exam of the source is moved by hand later, and the weekly timetable published last, as every new run. When it is solved,
also after a stop, `moved` in its status says how many exams left their old place; later moves by hand do not change it. A failed
run has none, and in a fresh run both fields are absent.

`ExamPlacements.startFrom(schedule, placements)` prepares a problem of `ExamService.problem`, so today's closed days and
rooms already count. It never adds a candidate (`apply`, which reads a stored schedule, does).

| Exam | Starts |
| --- | --- |
| Its old slot and room are still allowed | there; E19 costs its weight once when it leaves the date, hour or room, or loses its place |
| Its day or room is closed, or the room is now too small or of another type | without a slot and room, and E19 costs nothing wherever it goes |
| Agreed slot and room (E10, pinned) | at the agreed place, untouched |
| Only an agreed slot (E10) | in that slot, in its old room when that is allowed, else without a room |
| Not in the old schedule | as in a fresh run; placements of unknown exams are skipped |

* The parts of a sitting (E9) are handled one by one. A closed day frees all of them, a closed room only the part in it;
  E9 is hard and brings them together again.
* `ExamPlacements.moved(schedule)` counts the exams whose date, hour or room is not the old one, or that have no place now.
  It also counts those whose old place is not allowed any more, which E19 leaves out. Exams that the old schedule had
  not placed are not counted.
* In a fresh run no exam has a start, so E19 matches nothing.
* The live score of a solving run contains the points of E19, the stored score of a finished one does not: a stored schedule
  does not know its start, so the score stays the sum of the entries of `GET .../violations` (violations and the reward E12) and can be compared with that of a fresh run.
* The weight is measured on the official session with one day closed: [Q006](../../quality/Q006-exam-solver-quality.md).

## Moving an exam by hand

`POST /api/exam-schedules/{examScheduleId}/moves` (staff and admin, #868) moves one exam (`examId`) of a solved draft
to a new `date` and `start`, a new `roomId`, or both; what is left out stays. With `preview: true` it only calculates.
The answer has the score before and after and every rule whose score or number of matches changed, worse ones first.
No other exam moves, except those of the sitting:

* A new time moves every placed exam with the same `sitting` (E9), each in its own room. An unplaced one stays
  unplaced. A new room changes only the named exam.
* An unplaced exam needs a time and a room. When only its slot was agreed (E10), the room is enough.

| Refused (400, reason in Bulgarian, nothing stored) | Rule |
| --- | --- |
| Unknown exam or room; `date` without `start` or the reverse; a request that changes no placement | — |
| A time that is no slot of the session, or from which a moved exam would end after 20:00 | E1 |
| A new date that is non-teaching in today's academic calendar. A new room, or another hour on the exam's present date, stays possible when that date has become non-teaching | F6 |
| Another time than the agreed one, when the exam or another exam of its sitting has a `fixed` slot | E10 |
| Another room, when the exam's `fixed` names one; without a room in `fixed` the room is open | E10 |
| A closed room (#891) | — |
| A room outside the exam's candidates: wrong type, not in `rooms[]`, or too small while others seat the students | E6, E7 |

Every other rule (E2–E5, E8, E11–E14, E16–E18) is only reported, so staff decide. E19 matches nothing here, because a
stored schedule is read without a start. E12 is a reward: its `matches` are wishes
that are met, so it comes with `reward: true` and is `worse` when there are fewer of them.

A preview and a save are both 409 when the run is not a solved draft (solving, failed, published, cancelled) or when
`version` is not the stored one. A save raises `version` by one and lets the calendar files be written again.

`GET /api/exam-schedules/{examScheduleId}/places?examId=…` (staff and admin, #869) lists, with the same checks, the times
and rooms that a move accepts for one exam of a solved draft, its present place included, names the exams of the sitting
that move with it, and gives the reason instead of a list when the time or the room is agreed (E10).

In the client staff press „Премести“ at an exam of a solved draft on the tab „Изпити“ (`ExamMoveDialog`, #870). The dialog
offers the dates, hours and rooms of `places`, asks for a preview 250 ms after the last choice and shows the score and
each changed rule; for E12 it says how many preferred times are met. When a hard rule gets worse, the save needs a tick
in the dialog. After a 409 „Зареди отново“ reads the schedule and its version again. After a save the exams, the broken
rules and the ignored wishes are read again, also when the score is the same.

## HTML export

`GET /api/exam-schedules/{examScheduleId}/export` (F12, #953) returns a schedule as one HTML file laid out like the
official exam pages (`data/umo/exams/html.tar.gz`), ready to publish or print. A published schedule is public, any other
only for staff. The file is rendered on request, so it always shows the present places.

The heading has the kind of session, the study form, the first and last day and, when the session names them, the
academic year and the semester. Without an academic year that line is missing.

| Exams | Tables | Columns |
| --- | --- | --- |
| Full-time, with groups | one per group (specialty, course, language, group, subgroup) | Дисциплина, Преподавател, Дата, Зала, Час |
| Part-time, with groups | one per specialty, course and language | the same; when the schedule holds regular exams and resits, Дата, Зала, Час twice: „Редовна сесия“ and „Поправителна сесия“ |
| Without groups | one for the whole file, a row per exam | №, Преподавател, Дата, Зала, Час |

* A resit without groups takes those of its regular exam (`resitOf`). In a part-time table a resit stands in the row of
  its regular exam; when that exam is not in the table, or already has a resit beside it, the resit has its own row. A
  row with both names the examiners of both, each once.
* Tables are sorted by course, specialty, language and group, with numbers compared as numbers (`1.2` before `1.10`);
  rows by date, hour and discipline, in a part-time table by the regular date, rows without one last.
* An exam without a slot or room is in no table. It is listed once at the end under „Неразпределени изпити“.
* `group` and `teacher` are the exact texts of `groups` and `examiners` in `GET .../exams`; a resit without groups
  counts for those of its regular exam. Both together narrow further, a blank value does not filter, and they apply to
  the unplaced exams too. The columns do not depend on them. Without a match the file says „Няма изпити, отговарящи на
  търсенето.“
* In print a group's table stays on one page; the long table without groups breaks only between rows and repeats its header.
* The stream (Поток) and the department of the official pages are left out, because a session document has neither.

On the tab „Изпити“ the button „HTML експорт“ stands beside the filters of a schedule that has exams, for staff and visitors
(#954). The new tab opens during the click and gets the file once it has loaded with the login token, as on „Разписи“
(`useExportTab`). When that fails, the tab closes and the reason stands under the filters until the next try or another schedule.

## Requirements (EARS)

| ID | Requirement |
| --- | --- |
| EX-1 | When an exam session document is submitted, the system shall validate it and report every error with its field. |
| EX-2 | When exam generation is started, the system shall assign every exam a slot and a room within the requested time limit and report progress, score and unplaced exams. |
| EX-3 | The system shall plan regular and resit sessions separately, each with its own minimum gap for full-time and part-time study (F8). |
| EX-4 | The system shall respect teachers' unavailable exam times and prefer their preferred days and hours (F9). |
| EX-5 | The system shall take each exam rule's level and weight from configuration (F3). |
| EX-6 | The system shall explain an exam schedule's score: every broken rule with its level, count and example exams (F15). |
| EX-7 | Where the input is marked synthetic, the system shall show that on every view and export of its schedule. |
| EX-8 | When staff move one exam of a solved draft, the system shall show which rules change before saving, and shall change only that exam and, for a new time, its sitting (F2, F8, F15). |
| EX-9 | When staff ask for the exams of a semester of an imported dataset, the system shall propose one exam per discipline and whole group with a full-time lecture, without storing anything (F8). |
| EX-10 | When somebody who may see an exam schedule asks for its export, the system shall return it as one HTML file in the official layout, whole or for one group or examiner (F12). |
| EX-11 | When staff start an exam run from a solved schedule of the same session, the system shall keep each exam at its place unless the place is not allowed any more or moving the exam pays off, and shall say how many exams were moved (F2, F8, F13). |

## Acceptance criteria

| # | Given / When / Then | Test (planned, ticket) |
| --- | --- | --- |
| 1 | Given the synthetic regular session, when it is solved for 30 s, then 0 hard and every exam placed | `ExamServiceTest.synthetic_session_has_no_hard_violations` (#34) |
| 2 | Given two exams of a group on one day, then E2 penalises 1 | `ExamRulesTest.E2_GroupSameDay` (#34) |
| 3 | Given full-time regular exams of a group on Monday and Thursday, then E3 penalises 1 missing day | `ExamRulesTest.E3_MinDaysBetween` (#34) |
| 4 | Given the same pair in a part-time session configured with 3 days, then E3 does not penalise | `ExamRulesTest.E3_MinDaysBetween` (#34) |
| 5 | Given an examiner in two overlapping exams, then E4 penalises | `ExamRulesTest.E4_TeacherConflict` (#34) |
| 6 | Given 120 students in a 100-seat room, then E6 penalises 20 | `ExamRulesTest.E6_RoomCapacity` (#34) |
| 7 | Given an `UNAVAILABLE` date, then an exam of that teacher on it breaks E8 | `ExamRulesTest.E8_TeacherUnavailable` (#36) |
| 8 | Given `PREFERRED` mornings, then a morning exam earns weight 5 and an afternoon exam nothing | `ExamRulesTest.E12_TeacherPreferred`, `PreferenceExplainerTest` (#36) |
| 8a | Given a wish that conflicts with a hard rule, then it is ignored and the explanation names it and the rule | `PreferenceExplainerTest.a_wish_that_conflicts_with_a_hard_rule_is_ignored_and_explained` (#36) |
| 8b | Given a wish of a teacher without an exam, then the session is imported and the ignored wishes name the teacher and the reason | `PreferenceExplainerTest`, `ExamSchedulesResourceTest` (#532) |
| 8c | Given a solved schedule, when staff ask for its ignored wishes, then each comes with its reason, and with its exam when the teacher has one, and the exams stay the same; visitors get 401, other roles 403, also when it is published | `ExamSchedulesResourceTest` (#550) |
| 8d | Given a run that is solving or has failed, when staff ask for its ignored wishes, then 409 says why | `ExamRunsTest`, `ExamSchedulesResourceTest` (#550) |
| 8e | Given three ignored wishes and a time limit reached after the first, then all three are listed, the last two as not checked | `PreferenceExplainerTest` (#550) |
| 9 | Given `exam-min-days-between.level=OFF`, then E3 never penalises | `ExamConstraintWeightsTest.level_off_switches_the_rule_off` (#34) |
| 10 | Given a session with `firstDay > lastDay`, when it is submitted, then 400 names `session.lastDay` | `ExamSessionsResourceTest` (#37) |
| 10a | Given an unknown `fixed.room` or `resitOf`, when the session is submitted, then 400 names the exam and the value and nothing is stored | `ExamProblemBuilderTest`, `ExamSchedulesResourceTest` (#532) |
| 10b | Given a published schedule, when some or all of its days become non-teaching, then its exams, violations and status stay the same, also with fixed slots, and a new run avoids the new days | `ExamSchedulesResourceTest`, `ExamPlacementsTest`, `ExamCalendarTest` (#534) |
| 10c | Given a `fixed.room` that is closed, when the session is submitted, then 400 names the exam and says so; a session stored before still starts, with the agreed time and an open room | `ExamProblemBuilderTest`, `ExamMoveResourceTest` (#891) |
| 10d | Given a stored schedule, when a room is closed, gets fewer seats or another type, then its exams stay there | `ExamPlacementsTest`, `ExamMoveResourceTest` (#891) |
| 11 | Given a solved schedule, then the explanation lists hard rules first with example exams | `ExamExplainerTest` (#34) |
| 12 | The synthetic example is marked synthetic and consistent with this spec | `ExamSessionExampleTest` (#33, done) |
| 13 | Given the official full-time session (438 sittings), when it is solved for 60 s, then 0 hard, every exam placed and no two exams of a group under 4 days apart | `OfficialExamSessionSolveTest` (#34) |
| 14 | Given a resit planned before or on the day of its regular exam, then E16 is a hard violation | `ExamRulesTest.E16_ResitAfterRegular` (#34) |
| 14a | Given a weekly class in the room of an exam at an overlapping hour, then E17 is a hard violation, and the solver takes a free room when there is one | `ExamRulesTest.E17_RoomWeeklyClass`, `ExamServiceTest` (#902) |
| 14b | Given an exam during a class of an examiner, then E18 costs 20 soft points once per sitting | `ExamRulesTest.E18_TeacherWeeklyClass` (#902) |
| 14c | Given a weekly timetable and a session, then each class is a fact on exactly the exam days it is held on, and examiners who cannot be matched are listed with the reason | `WeeklyClassesTest`, `ExaminerNamesTest` (#902) |
| 14d | Given several imports with a published timetable, when a run starts, then it uses the one published last, never a draft or a cancelled one | `TimetableServiceTest`, `ExamWeeklyCheckResourceTest` (#903) |
| 14e | Given a solved run, when its weekly timetable is cancelled, another is published or the term start changes, then score, violations and weekly check stay the same | `ExamRunsTest`, `ExamWeeklyCheckResourceTest` (#903) |
| 14f | Given a run, when staff ask for its weekly check, then it names the timetable and the unchecked examiners, or says `NO_CLASSES`, `NO_TIMETABLE` or `NOT_RECORDED` | `UsedTimetableTest`, `ExamRunsTest`, `ExamWeeklyCheckResourceTest` (#903) |
| 14g | Given a run that did not fail, when staff choose it on the tab „Изпити“, then they read which weekly timetable it was planned around and which examiners were not checked, with the reason; visitors see and request nothing | `WeeklyCheck.test.tsx`, `ExamsPage.test.tsx`, `frontend/e2e/exams.spec.ts`, `frontend/e2e/weekly-check.spec.ts` (#904) |
| 14h | Given an earlier schedule of the session, when a run starts from it, then each exam starts at its old place if that is still allowed, else without one, and an agreed slot stays | `ExamPlacementsTest` (#950) |
| 14i | Given an exam that left its date, hour or room, then E19 costs its weight once, and nothing without a start or when it is `OFF` | `ExamRulesTest.E19_KeepPlacement`, `ExamConstraintWeightsTest` (#950) |
| 14j | Given a small session with one day closed, when it is solved from the old places, then only the exams of that day get another date or hour | `ExamServiceTest`; the official session is measured in Q006 (#950) |
| 14k | Given a published schedule with a day or room closed since, when a run starts from it, then no exam is there, the source stays the same and `moved` is the number of exams placed in the source whose date, start or room differs | `ExamFromScheduleResourceTest`, `ExamRunsTest` (#951) |
| 14l | Given an unknown source, one of another session, or one that is solving or has failed, when a run starts from it, then 404, 400 or 409 says why and nothing is stored | `ExamFromScheduleResourceTest`, `ExamRunsTest` (#951) |
| 14m | Given a finished run from a source, then its score is the sum of the entries of `GET .../violations`, the reward E12 for met preferred times included, and the `scoreBefore` of a preview | `ExamFromScheduleResourceTest`, `ExamRunsTest`, `ExamExplainerTest` (#951) |
| 14n | Given agreed dates that were closed later, when a new run starts, then 400 names every such exam in Bulgarian, and the solved schedule still opens | `ExamProblemBuilderTest`, `ExamFromScheduleResourceTest` (#951) |
| 14o | Given a session with solved schedules, when staff choose one in „Започни от“ and generate, then the run starts from it and, once solved, says how many exams were moved, also 0; another session or a cancelled schedule sets the field back, a refusal shows its reason, and visitors see none of it | `exams.test.ts`, `ExamsPage.test.tsx`, `frontend/e2e/exams-start-from.spec.ts`, `frontend/e2e/exams.spec.ts` (#952) |
| 15 | Given the official full-time resits, then there is one entry per teacher and they solve to 0 hard | `OfficialExamsTest`, `OfficialExamSessionSolveTest` (#34) |
| 16 | Given the official part-time session, then each exam and its resit are in one plan | `OfficialExamsTest` (#34); measured in Q006 |
| 17 | Given a solved draft, when one exam is moved, then only it or its sitting changes, the changed rules are listed, a refused move or a preview stores nothing, and of two saves with one version one gets 409 | `ExamMovesTest`, `ExamExplainerTest`, `ExamStoreTest`, `ExamMoveResourceTest` (#868) |
| 17a | Given a solved draft, when staff ask where an exam may go, then exactly the times and rooms that a move accepts are listed, an agreed one is empty with the reason, and nothing changes; visitors get 401, other roles 403 | `ExamMovesTest`, `ExamMoveResourceTest` (#869) |
| 17b | Given a solved draft on the tab „Изпити“, when staff move one exam in the dialog, then they read the changed rules before the save, and afterwards exactly that exam has the chosen place; visitors, students and other states have no button | `ExamMoveDialog.test.tsx`, `ExamsPage.test.tsx`, `frontend/e2e/exams.spec.ts` (#870) |
| 18 | Given the sample dataset, when staff ask for the exams of `ZIMEN`, then 104 exams are proposed, nothing is stored, and with a first and last day they are imported unchanged | `ExamProposalsTest`, `ExamProposalResourceTest` (#883) |
| 19 | Given the proposed exams, when staff tick those of one specialty and course and give the dates, then exactly these exams become a session whose schedule is solved | `ExamProposalPicker.test.tsx`, `ExamSessionForm.test.tsx`, `frontend/e2e/exams.spec.ts` (#884) |
| 20 | Given the official sessions with every exam placed, when they are exported, then the full-time file has 182 group tables with 537 rows, the part-time file 111 tables with 536 rows of a regular exam and its resit, and the full-time resit file one table with 198 teachers | `ExamDocumentsTest` (#953) |
| 20a | Given a schedule, when it is exported, then each placed exam has the date, hour and room of `GET .../exams` in the table of each of its groups, also after a move by hand, and unplaced exams are listed once | `ExamExportResourceTest`, `ExamDocumentsTest`, `ExamHtmlRendererTest` (#953) |
| 20b | Given a group, a teacher or both, when a schedule is exported, then only their exams are in the file; visitors get only published schedules | `ExamDocumentsTest`, `ExamExportResourceTest` (#953) |
| 20c | Given a schedule with exams on the tab „Изпити“, when staff or a visitor press „HTML експорт“, then one new tab shows the file of that schedule for the chosen filters, or closes with the reason on the page | `client.test.ts`, `ExamScheduleView.test.tsx`, `ExamsPage.test.tsx`, `frontend/e2e/exams.spec.ts` (#954) |
