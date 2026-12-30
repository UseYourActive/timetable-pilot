# Flows and states

## From generation to export

```mermaid
sequenceDiagram
  actor Staff
  participant Client
  participant Server
  participant DB as PostgreSQL
  participant Export as Export service
  Staff->>Client: Generate
  Client->>Server: POST /api/timetables
  Server->>DB: Load data
  Server->>Server: Solve in the background
  Server->>DB: Save result + event
  Export->>DB: Claim event (FOR UPDATE SKIP LOCKED)
  Export->>Server: GET sheets and time grid
  Export->>DB: Save HTML file, mark event handled
  Client->>Server: Get timetable
  Server-->>Client: JSON
```

When a run is solved, the server saves the result and a `planning-finished` event to the `outbox_event` table in one transaction ([ADR 0009](../decisions/0009-export-service-and-event.md)): either both are stored or neither. A failed or interrupted run writes no event. The export service (`timetable-export`, its own container) claims each event with `FOR UPDATE SKIP LOCKED`, so with several instances each try of an event happens once; it fires a CDI `PlanningFinished` event, calls every exporter on its own, each in its own transaction (one that fails, also in the database, is rolled back and logged, the others still run), stores each file in `export_file` (the calendar exporter: one iCalendar file per group and teacher in `calendar_file`) and marks the event `HANDLED`. If an exporter failed, the event is tried again with growing waits and marked `GIVEN_UP` after the highest number of tries (#541). `GET /api/timetables/{id}/export` without a filter serves the stored HTML file; with a filter, before the file exists, or while an event of a later change (a move, #533, other dates, #543, or a class not held on a date, #887) is not handled, the server renders it on request.

### The `planning-finished` event

One row of `outbox_event` per solved run and one more per saved move by hand of a class (#533) or an exam (#868). A changed first teaching day, part-time period or academic calendar writes one for each solved draft and published timetable, in the transaction of the change (#543); saving equal values writes none. Recording that a class is not held on a date, or withdrawing it, writes one for each solved draft and the published timetable of the same dataset (#887). A preview, a refused move and a pin write none. Other modules read it from the database; events stay there across restarts until a reader marks them handled or gives them up.

| Column | Type | Meaning |
|---|---|---|
| `id` | UUID | Unique id of the event; a reader uses it to handle each event once. |
| `event_type` | VARCHAR(50) | `planning-finished` for a weekly timetable, `exam-planning-finished` for an exam schedule. The export service claims both; `exam-planning-finished` fires `ExamPlanningFinished` and only the exam calendar exporter runs (#258). |
| `timetable_id` | UUID | The solved run (`timetable.id`); its status, score and assignments are in `timetable`. Deleting the run deletes its events. Empty for an exam event. |
| `exam_schedule_id` | UUID | The solved exam run (`exam_schedule.id`); empty for a weekly event. A check makes exactly one of the two set. |
| `created_at` | TIMESTAMPTZ | When the event was written: the run's `finished_at`, or the time a move, other dates or a class not held was saved. |
| `state` | VARCHAR(20) | `PENDING` when written; `HANDLED` once a reader has handled it; `GIVEN_UP` after the highest number of failed tries. |
| `handled_at` | TIMESTAMPTZ | When it was handled; empty while pending and when given up. |
| `tries` | INTEGER | How often a reader has tried the event; 0 when written. |
| `next_try_at` | TIMESTAMPTZ | When a failed event is due again; empty before the first try and when none follows. |

A reader picks pending events that are due, oldest first (`where state = 'PENDING' and (next_try_at is null or next_try_at <= now()) order by created_at`, index `outbox_event_pending_idx`), handles them and sets `state = 'HANDLED'` and `handled_at` in the same transaction; after a failure it sets `tries` and `next_try_at` instead. An event waits while an older one of the same timetable or exam schedule is due or in work, so two instances never write its files in the wrong order; an older event between two tries blocks nothing.

## Life of a timetable

```mermaid
stateDiagram-v2
  [*] --> Solving
  Solving --> Draft: solved
  Solving --> Failed: error
  Draft --> Draft: edit
  Draft --> Published: publish
  Published --> Cancelled: cancel
  Cancelled --> [*]
  Failed --> [*]
```

`Solving` and `Failed` are the solver states (`status` of a run). A solved run starts as a draft; the publication state is the `publication` column of `timetable` (migration `V6`), checked by the domain class `planning/entity/Publication.java`. Only two steps exist:

| Step | Endpoint | From | To | Records |
|---|---|---|---|---|
| publish | `POST /api/timetables/{id}/publish` | `DRAFT` | `PUBLISHED` | `published_at`, `published_by` |
| cancel | `POST /api/timetables/{id}/cancel` | `PUBLISHED` | `CANCELLED` | `cancelled_at`, `cancelled_by` |

Any other step, and any step on a run that is solving or has failed, is refused with 409 and changes nothing. Until login exists the user is recorded as `unknown`.

- **One published timetable per dataset.** Publishing a draft cancels the timetable of the same dataset that was published before, in the same transaction and with the same user and time. The steps of `TimetableStore.transition`:
  1. lock the row of the dataset, so two publishes that arrive together run one after the other, then lock and read the draft (409 when it is no draft);
  2. cancel the published timetable of the dataset, if there is one, and write that to the database;
  3. publish the draft and store the timetable cancelled in step 2 as the one it replaced.

  Of two simultaneous publishes both answer 200; the one that got the lock later stays published and the other is cancelled (#537). The partial unique index `timetable_one_published_idx` (migration `V20`) refuses a second published row whatever writes it, which is why step 2 comes before step 3. `V20` kept the newest published row of each dataset and cancelled the others.
- **What it replaced (#894).** The column `replaced_timetable_id` (migration `V25`, `replacedTimetableId` of `TimetableStatus`) names the timetable that a publish cancelled. It is empty when nothing of the dataset was published at that moment, so a cancel by hand breaks the chain: the next published timetable has nothing to compare with. It is also empty for timetables published before `V25`. While a timetable is published, its sheets of groups and rooms give each class that is `MOVED` against the replaced one its earlier day, start hour, date and room (`SheetEntry.earlier`, the `before` of [What changed](#pinning-classes-and-re-solving-f2)). The source of a re-solve does not matter here, and drafts and cancelled timetables have no `earlier`. The HTML export and the calendar files do not show it.
- **Cancelled is kept.** A cancelled timetable is left out of `GET /api/timetables` (the public list) unless `includeCancelled=true` is given; it can still be opened by its id, with its sheets and export.
- Runs solved before `V6` became drafts.

**A stopped run** (`POST /api/timetables/{id}/stop`) also ends as `SOLVED`, with the best solution so far. `solution` then holds only the classes placed until that moment, and the column `unassigned` (migration `V19`) says how many have no time or room; a run stopped while it still waits for a free solver has none placed and no score. `TimetableStatus.feasible` is true only when no hard rule is broken and `unassigned` is 0, so an unfinished timetable is never called feasible, although it can still be published. The number is stored when a run ends and with every change saved by hand; a failed or interrupted run counts all its classes. `V19` calculated it for older runs as `lesson_count` minus the length of `solution`.

Roles for publishing come with the access rules.

### Moving a class by hand (F2, F15)

`POST /api/timetables/{id}/moves` takes one class (`lessonId`), a new `day` and `startHour`, a new `roomId`, or both, and the `version` the editor loaded (`version` of `TimetableStatus`, column `version` of `timetable`, migration `V8`).

```mermaid
sequenceDiagram
  actor Staff
  participant R as TimetablesResource
  participant S as TimetableService
  participant DB as TimetableStore
  participant E as Export service
  Staff->>R: POST /moves {lessonId, day, startHour, roomId, version, preview}
  R->>S: move(id, Move, preview)
  S->>DB: find(id): status, version
  S->>S: load assignments, analyze (before)
  S->>S: Moves.apply, analyze (after), ViolationExplainer.changes
  alt preview
    S-->>R: result, saved=false
  else save
    S->>DB: saveEdit(id, version, score, assignments, unassigned) under a row lock
    DB-->>S: version + 1, or 409
    Note over DB: same transaction: one planning-finished event
    S-->>R: result, saved=true
  end
  R-->>Staff: score before and after, changed rules, all violations
  opt after a save
    E->>DB: claim the event
    E->>R: GET sheets and time grid
    E->>DB: replace the HTML and calendar files, mark the event handled
  end
```

- The score is calculated without solving (Timefold `SolutionManager.analyze`). The answer lists every rule whose score changed (`changes`, worse ones first, with examples) and every rule broken after the move (`violations`).
- **Preview** (`preview: true`) only calculates; nothing is stored and the version stays.
- **Two editors.** A save is accepted only at the stored version, checked under a row lock; it raises the version by one. The second editor who sends the same version gets 409 and has to reload. A preview with an old version is also 409, so nobody judges a change against a timetable that no longer exists.
- **Files follow the move (#533).** The event of a saved move makes the export service write the HTML file and all calendar files again, under the same calendar keys and event UIDs. If saving fails, neither the move nor the event is stored. Until every event of the timetable is handled, `GET /export` without a filter is rendered from the saved classes, not served from the file (`TimetableStore.exportIsCurrent`).
- **Drafts only.** A published or cancelled timetable can be previewed but not changed (409); a run that is solving or has failed gives 409 for both.
- **400 with the reason** for an unknown class, room, day or start time, a day without a start hour, nothing to change, or a room or start time outside the class's candidates (rooms that meet its needs, R12; start times for its length, R1). A closed room is never offered and is refused by name; a class that is already in it may stay there when only its time changes (#891). Those are the solver's value ranges; every other rule is reported as broken, not refused.

- **Which rooms (#867).** Before a move, `GET /api/timetables/{id}/lesson-rooms?lessonId=…&day=…&startHour=…` lists the rooms a weekly class may use (`Lesson.getCandidateRooms`, the rooms a move accepts) with `free`: `LessonRooms` places a copy of the class at the asked time and compares it with every other placed class (`Lesson.clashesWith`, as R10 does), so opposite weeks and touching hours leave a room free, and a shared sports hall always is. Free rooms come first, each part sorted by id. It reads the stored assignments without calculating the score and changes nothing. An unknown or part-time class, an unknown day, a start hour outside R1 or a missing parameter is 400, an unknown timetable 404, one that is not solved 409. Staff only. The grid editor sends `roomId` only when the room differs from the present one.

### A class that is not held on one date (F2)

`POST /api/timetables/{id}/lesson-cancellations` takes a `lessonId` and a `date` and stores one row in `lesson_cancellation` (migration `V22`). The run and its version are not touched.

```mermaid
sequenceDiagram
  actor Staff
  participant R as LessonCancellationsResource
  participant S as LessonCancellationService
  participant DB as Stores
  Staff->>R: POST /lesson-cancellations {lessonId, date}
  R->>S: cancel(id, lessonId, date, user)
  S->>DB: lock the dataset, as publishing does
  S->>DB: find(id): published? else 409
  S->>S: LessonCancellations.requireHeld (class held on the date? else 400)
  S->>DB: store the record, or keep the one there (new hour when it changed)
  opt the record is new or changed
    S->>DB: same transaction: one planning-finished event per draft and published timetable of the dataset
    Note over S: after the commit SheetCache drops the sheets of the dataset
  end
  S-->>R: the record
  R-->>Staff: 200, applies = true
```

- **Locks.** Marking and publishing lock the same dataset row, so a class is never checked against a timetable that is being replaced, and two equal requests leave one record. The constraint `lesson_cancellation_once` guards the same.
- **One rule.** `LessonCancellations.whyNotApplied` decides whether a record applies to a timetable, or gives the reason in Bulgarian. `GET`, `cancelled` in `/substitutions` and the sheets use it; it is computed on every read, for the sheets when they are built, because another timetable, term start or academic calendar changes the answer.
- **Sheets and calendars (#887).** `LessonCancellationService.dates` collects the records that apply, and `CancelledDates.mark` puts each date into `cancelledDates` of the class, on every sheet whose groups have it in that week. `DELETE` fires the same `CancellationsChanged` as `POST`. `CalendarBuilder` writes such a date as an event with `STATUS:CANCELLED` and the same UID.
- **From the dialog to the visitor (#889).** On „Разписи“ `CancelClassDialog` reads `/api/term`, `/filters` and `/sheets?teacher=…`, finds the classes of the chosen date with `weeklyClassesOn` and sends the `POST`. `CancelledClasses` shows the answer at once, then reads the records again, and the page its sheets. A visitor gets the date in `cancelledDates` with the next `GET /sheets`; a subscribed calendar gets the cancelled event after the export service has handled the event of the outbox. „Възстанови“ goes the same way with `DELETE`.
- **Dataset, not run.** Class ids are the same in every run of a dataset, so nothing is copied on publishing. `DELETE …/{cancellationId}` finds the record through the dataset of the timetable in the path; a record of another dataset is 404.

### Pinning classes and re-solving (F2)

Staff pin the classes that must stay where they are and let the solver plan the rest around them, starting from the current timetable instead of from nothing.

- **Pin or unpin.** `POST /api/timetables/{id}/pins` takes `lessonIds`, `pinned` (true or false) and the loaded `version`. It is saved like a move by hand: drafts only, at the stored version, raising it by one (409 otherwise), but it writes no event, because no file changes. An unknown class, an empty list or pinning a class without a time and room is 400. The pin is stored with the assignment (`"pinned": true` in `timetable.solution`); assignments stored before pins existed read as not pinned. `GET /sheets` returns it as `SheetEntry.pinned`, only for the pinned classes of a draft; the raised version makes `SheetCache` build the sheets again.
- **Re-solve.** `POST /api/timetables` with `fromTimetableId` starts a new run from that timetable: every class starts where it is (`Assignments.startFrom`), pinned classes carry Timefold's `@PlanningPin` and are never changed by the solver, not even when they break a hard rule (the violation is reported by the score and `GET /violations`). A class whose stored time or room is no longer among its candidates starts unplaced and unpinned; so does every class, pinned or not, in a room that was closed since (#891), and the solver gives it an open room. The stored timetable itself keeps the class there: `Assignments.apply` makes the stored room a candidate of that class, because Timefold scores a class only on one. The new run remembers its source (`sourceTimetableId`, column `source_timetable_id`, migration `V9`) and, once solved, how many classes it moved away from it (`moved`, column `moved_count`). An unknown source is 404, one that is not solved 409.
- **A source of another import (#896).** Class ids come from row numbers, so after a corrected row the same id can be another class. `LessonMatcher` therefore pairs the weekly classes of both imports by teacher id, discipline, kind, groups and weeks; for sport, and for a teacher without an id, the teacher's name decides, because the import numbers the teachers of sport by their place in the file. Twins are paired in the order of the import, the extra ones stay without a pair. `Assignments.translate` gives the stored assignments the new ids and drops those without a pair and all part-time ones; then `Assignments.startFrom` works as above. `GET /api/timetables/{id}/class-matches?datasetId=` returns the same pairing as numbers (`recognised`, `added`, `removed`) before the start; an unknown timetable or dataset is 404, a timetable that is not solved 409, a missing `datasetId` 400.
- **Stability (R15, `keep-placement`).** Each class whose time or room differs from where the re-solve started costs one soft point times its weight (10), so a class moves only when that pays off elsewhere. A fresh run has no start placement, so the rule matches nothing there.
- **What changed (F2, F14).** `GET /api/timetables/{id}/changes?against={otherId}` compares two solved runs class by class (`TimetableChanges.compare`, computed on request, not stored): `MOVED` when day, start hour, date or room differ, `ADDED` when placed only in the newer one, `REMOVED` when placed only in the older one; pins alone are ignored. The answer counts the changed classes, distinct teachers and whole groups (`StudentGroup.cohortKey()`), per teacher and per group, and lists the lines by teacher name, day and start hour. Without `against` the run's `sourceTimetableId` is used, else the published run of the dataset; with neither, or `against` the run itself, the answer is empty and has no `against`. For a run of another import the classes are paired by `LessonMatcher`, a class without a pair is `ADDED` or `REMOVED` when it is placed, and part-time classes give no line; the `lessonId` of a `REMOVED` line is then the id in the older import. A run that is not solved is 400, an unknown id 404. Staff only, since it reads drafts.

```mermaid
sequenceDiagram
  actor Staff
  participant R as TimetablesResource
  participant S as TimetableService
  participant DB as TimetableStore
  participant T as Timefold
  Staff->>R: POST /pins {lessonIds, pinned, version}
  R->>S: pin(id, lessonIds, pinned, version)
  S->>DB: savePins(id, version, score, assignments with pins, unassigned)
  Staff->>R: POST /timetables {datasetId, fromTimetableId}
  R->>S: start(dataset, limit, source)
  S->>DB: source solution
  S->>S: Assignments.startFrom (place, pin, remember start)
  S->>T: solve; pinned classes fixed, R15 active
  T-->>S: best solution
  S->>DB: finish(score, assignments, moved, unassigned)
  Staff->>R: GET /timetables/{id}/changes
  R->>S: changes(id, against = source or published)
  S->>DB: both solutions
  S->>S: TimetableChanges.compare (moved, added, removed; teachers, groups)
```

## Exam schedules through the API (F8, F13, F14, F15)

Staff can start from a proposal: `GET /api/datasets/{datasetId}/exam-proposal?semester=ZIMEN|LETEN` turns the full-time lectures of an imported dataset into a list of exams (`ExamProposals`, #883). It stores nothing; its `exams` fit step 1 unchanged once staff add the session. In the client staff tick and correct them on the tab „Изпити“ (`ExamProposalPicker`, #884). The rules are in the [exam spec](../specs/exams/exam-planning.md#proposed-exams).

1. `POST /api/exam-sessions` stores an exam session document (`ExamSessionInput`, [exam spec](../specs/exams/exam-planning.md)) as-is in `exam_session` after building its problem once; a missing or wrong field is 400 and the detail names it (`Грешно поле session.firstDay: ...`).
2. `POST /api/exam-schedules {sessionId, timeLimitSeconds, fromExamScheduleId}` starts the `exams` solver in the background (202), around the classes of the weekly timetable published last (`PublishedTimetables`, E17 and E18, #903); what the run used is stored at once in `exam_schedule.weekly_timetable` (`UsedTimetable`, `V26`). With the optional `fromExamScheduleId` the run starts from the places that solved schedule of the same session has at that moment (`ExamPlacements.startFrom`, #951); an unknown source is 404, one of another session 400, one that is solving or has failed 409. `sourceExamScheduleId` and, once solved, the number of `moved` exams are in the status (`exam_schedule.source_exam_schedule_id` and `moved_count`, `V27`), and the stored score leaves the points of E19 out. The rules are in the [exam spec](../specs/exams/exam-planning.md#starting-from-an-earlier-schedule). `GET /api/exam-schedules/{id}` shows the live score while solving, `POST .../stop` keeps the best schedule so far.
3. A solved run stores its placements (exam id, date, start, room) in `exam_schedule.solution`, becomes a `DRAFT` and writes one `exam-planning-finished` event in the same transaction. The export service claims it and stores one iCalendar file per group and per examiner of the placed exams in `exam_calendar_file` (#258). A run left solving by a restart is marked failed (`Прекъснато от рестарт`).
4. `GET .../exams` lists the exams in time order, `GET .../violations` explains the score (hard rules first, met preferred times last), `POST .../publish` and `.../cancel` follow the same states as weekly timetables; publishing cancels the older published schedule of the same session, with the same steps: `ExamStore.transition` locks the row of the session first, and the index `exam_schedule_one_published_idx` (`V20`) refuses a second published one (#537). A solved run is read from its stored placements and the session document, never from the academic calendar of today, so a non-teaching day added later leaves it as it was, also in the calendar files; only an import and a new run use the calendar (#534). The same holds for the weekly classes: they come from `weekly_timetable`, never from the timetable published today, and `GET .../weekly-check` tells staff which timetable it was and which examiners were not checked (#903).
5. `GET .../calendars` lists the stored exam calendars of a run (groups first, then examiners, each by name; empty when none is stored yet). Each `url` is `/api/exam-calendars/<key>`, a subscription address that serves the file of the newest published schedule with that key, so it follows re-publishing and falls back to the older published one after a cancel (404 `Няма публикуван календар <key>` when none is left; 400 for a key of another shape) (#259).
6. `POST .../moves {examId, date, start, roomId, version, preview}` moves one exam of a solved draft by hand (#868), as `POST /api/timetables/{id}/moves` moves a class: `ExamScheduleService.move` analyses the stored schedule before and after `ExamMoves.apply`, and `ExamExplainer.changes` lists the rules that got worse or better. `ExamStore.saveEdit` saves under a row lock at the loaded `version` (column of `exam_schedule`, `V21`, also in `ExamScheduleStatus`), raises it by one and writes one `exam-planning-finished` event in the same transaction, so the calendar files are written again. Unlike the weekly move, a preview of a published or cancelled schedule is 409 too. `GET .../places?examId=` (#869) lists the times and rooms a move accepts: `ExamMoves.places` uses the checks of `ExamMoves.apply`. What moves with the exam, what is refused and what is only reported is in the [exam spec](../specs/exams/exam-planning.md#moving-an-exam-by-hand).
7. `GET .../export?group=&teacher=` returns the schedule as one HTML file in the layout of the official exam pages (#953). It is rendered on request from the stored schedule (`ExamDocuments`, `ExamHtmlRenderer`), so a moved exam is at its new place in the next export; the export service has no part in it. Tables, order and filters are in the [exam spec](../specs/exams/exam-planning.md#html-export).

Access (Q004, ADR 0010): proposing exams, importing, starting, reading the weekly check, moving an exam, stopping, publishing, cancelling and listing sessions need the role `staff` or `admin` (401 without a login, 403 with another role). Published schedules and their exams, violations, HTML export and calendar lists are public, and so is every exam calendar address (it serves only published files); anonymous visitors get only published schedules in the list and 401 for any other. Publishing records the user's name. Until the token check of #26 exists, no production request has a login, so only the public reads work there.
