# Access rules of the REST API (F14, Q004)

The server checks every bearer token against the Keycloak realm `timetable` (ADR 0010): signed by the
realm, not expired, for the audience `timetable-api`; the roles come from `realm_access/roles`.
A request without a token is anonymous. A token that is expired, badly signed or for another
audience is refused with `401`, also on public endpoints.

Rules:

* `public`: everybody, also without login.
* `published`: everybody may read a **published** timetable or exam schedule; staff and admin read
  every one. Without login a draft, a cancelled and an unknown id all give the same `401`, and a login
  without a staff role gets `403`, so the answer never tells that a draft exists. Lists show
  anonymous visitors only the published ones.
* `staff`: the roles `staff` or `admin` only; without login `401`, with a login of another role `403`.

The server has no endpoint for `admin` alone: assigning roles is in the authentication service
(`PUT`/`DELETE /auth/users/{username}/roles/{role}`, admin only). Rights per department or faculty
are out of scope.

**Services.** The export service (ADR 0009) reads the sheets of a finished draft, so it needs `staff`:
it logs in with client credentials as the Keycloak client `timetable-export`, whose tokens carry the
realm role `staff` through a hardcoded-role mapper and the audience `timetable-api`. Its secret comes
from the environment (`QUARKUS_OIDC_CLIENT_CREDENTIALS_SECRET`, `EXPORT_CLIENT_SECRET` in `.env`).

**Without Keycloak** (tests, agent workspace) the server trusts a fixed public key instead of the
realm: `QUARKUS_PROFILE=prod,standalone` clears the realm URL and `QUARKUS_OIDC_PUBLIC_KEY` gives the key.
An empty `QUARKUS_OIDC_AUTH_SERVER_URL` does not clear it.

**Deny by default.** `quarkus.security.jaxrs.deny-unannotated-endpoints=true` refuses an endpoint
whose resource method has no rule. `AccessRulesTest` reads this table and fails when an operation of
the contract is missing here, or when its `@PermitAll`/`@RolesAllowed` in the code differs from the
row. `AccessTest` calls every row as anonymous, staff, admin and a login with another role, and
also sends expired, badly signed and wrong-audience tokens.

| Operation | Method | Path | Rule |
| --- | --- | --- | --- |
| listDatasets | GET | /api/datasets | staff |
| importDataset | POST | /api/datasets | staff |
| getDataset | GET | /api/datasets/{datasetId} | staff |
| listCourseProjects | GET | /api/datasets/{datasetId}/course-projects | staff |
| proposeExams | GET | /api/datasets/{datasetId}/exam-proposal | staff |
| listRooms | GET | /api/rooms | staff |
| updateRoom | PUT | /api/rooms/{roomId} | staff |
| getSettings | GET | /api/settings | staff |
| updateSettings | PUT | /api/settings | staff |
| listNonTeachingDays | GET | /api/non-teaching-days | staff |
| replaceNonTeachingDays | PUT | /api/non-teaching-days | staff |
| suggestPublicHolidays | GET | /api/non-teaching-days/public-holidays | staff |
| getTerm | GET | /api/term | public |
| listTeacherAvailability | GET | /api/teacher-availability | staff |
| updateTeacherAvailability | PUT | /api/teacher-availability | staff |
| listTeacherCommitments | GET | /api/teacher-commitments | staff |
| updateTeacherCommitment | PUT | /api/teacher-commitments | staff |
| listConstraints | GET | /api/constraints | public |
| getTimeGrid | GET | /api/time-grid | public |
| listTimetables | GET | /api/timetables | published |
| startTimetable | POST | /api/timetables | staff |
| getTimetable | GET | /api/timetables/{timetableId} | published |
| stopTimetable | POST | /api/timetables/{timetableId}/stop | staff |
| publishTimetable | POST | /api/timetables/{timetableId}/publish | staff |
| cancelTimetable | POST | /api/timetables/{timetableId}/cancel | staff |
| moveLesson | POST | /api/timetables/{timetableId}/moves | staff |
| listLessonRooms | GET | /api/timetables/{timetableId}/lesson-rooms | staff |
| pinLessons | POST | /api/timetables/{timetableId}/pins | staff |
| getViolations | GET | /api/timetables/{timetableId}/violations | staff |
| getTimetableChanges | GET | /api/timetables/{timetableId}/changes | staff |
| getClassMatches | GET | /api/timetables/{timetableId}/class-matches | staff |
| listSubstitutions | GET | /api/timetables/{timetableId}/substitutions | staff |
| listLessonCancellations | GET | /api/timetables/{timetableId}/lesson-cancellations | staff |
| cancelLesson | POST | /api/timetables/{timetableId}/lesson-cancellations | staff |
| restoreLesson | DELETE | /api/timetables/{timetableId}/lesson-cancellations/{cancellationId} | staff |
| getFilterOptions | GET | /api/timetables/{timetableId}/filters | published |
| listSheets | GET | /api/timetables/{timetableId}/sheets | published |
| listRoomSheets | GET | /api/timetables/{timetableId}/room-sheets | published |
| exportHtml | GET | /api/timetables/{timetableId}/export | published |
| listCalendars | GET | /api/timetables/{timetableId}/calendars | published |
| getCalendar | GET | /api/calendars/{calendarKey} | public |
| listExamSessions | GET | /api/exam-sessions | staff |
| importExamSession | POST | /api/exam-sessions | staff |
| listExamSchedules | GET | /api/exam-schedules | published |
| startExamSchedule | POST | /api/exam-schedules | staff |
| getExamSchedule | GET | /api/exam-schedules/{examScheduleId} | published |
| listScheduledExams | GET | /api/exam-schedules/{examScheduleId}/exams | published |
| getExamViolations | GET | /api/exam-schedules/{examScheduleId}/violations | published |
| listIgnoredWishes | GET | /api/exam-schedules/{examScheduleId}/ignored-wishes | staff |
| getExamWeeklyCheck | GET | /api/exam-schedules/{examScheduleId}/weekly-check | staff |
| stopExamSchedule | POST | /api/exam-schedules/{examScheduleId}/stop | staff |
| publishExamSchedule | POST | /api/exam-schedules/{examScheduleId}/publish | staff |
| cancelExamSchedule | POST | /api/exam-schedules/{examScheduleId}/cancel | staff |
| moveExam | POST | /api/exam-schedules/{examScheduleId}/moves | staff |
| listExamPlaces | GET | /api/exam-schedules/{examScheduleId}/places | staff |
| exportExamHtml | GET | /api/exam-schedules/{examScheduleId}/export | published |
| listExamCalendars | GET | /api/exam-schedules/{examScheduleId}/calendars | published |
| getExamCalendar | GET | /api/exam-calendars/{calendarKey} | public |
| importStudents | PUT | /api/datasets/{datasetId}/students | staff |
| getStudentTimetable | GET | /api/students/{facultyNumber}/timetable | public |
| getStudentExams | GET | /api/students/{facultyNumber}/exams | public |

A published exam schedule carries the name, kind, study form and dates of its session (ticket #561);
the sessions themselves (`listExamSessions`) stay staff only.

The exam violations of a published schedule are public (ticket 25, `ExamSchedulesResourceTest`);
those of a weekly timetable, its substitutions (teacher absences) and its changes against another
timetable (drafts included) are for staff. So are the records of classes that are not held on one date
(ticket #886): they name the user who made them. The public sheets, also those found by faculty number, and the
calendars show only the date itself (`cancelledDates`, ticket #887), never who recorded it, when, or a reason.

The public sheets of a published timetable, also those found by faculty number, give the earlier day, hour, date and room of
a class that moved since the timetable it replaced (`earlier`, ticket #894). Visitors read the id of the replaced timetable
(`replacedTimetableId`), but not that timetable: it is cancelled, so it answers `401`, and `/changes` stays for staff.

The ignored teacher wishes of an exam schedule (`listIgnoredWishes`, ticket #550) are for staff only, also when the
schedule is published: they hold names, absences and wishes of teachers, which visitors do not need to read a schedule.

So is the weekly check (`getExamWeeklyCheck`, ticket #903), because it names the examiners who could not be checked.

A calendar file (`getCalendar`) is public because calendar apps subscribe to its address without a
token; it serves only the file of the newest published timetable, so a draft's calendar gives `404`. The same holds for an exam calendar (`getExamCalendar`,
ticket #259): it serves only the file of the newest published exam schedule with the key.

The term (`getTerm`, ticket #480) is public: students need the term start and the named
non-teaching days to know which teaching week it is, and they contain nothing personal. The
part-time period stays in the staff-only settings.

A student's own timetable (`getStudentTimetable`, ticket #42) is public: students have no login. It
shows only published timetables, gives the same `404` for an unknown number and one without a
published timetable, and is limited per client address (`429`). The list of faculty numbers is
imported by staff. A student's own exams (`getStudentExams`, ticket #493) are public in the same
way: only published exam schedules are read, an unknown number and one without a matching exam get
the same `404`, and both lookups count against the same limit per client address.

Health (`/q/health`), metrics and the OpenAPI document are not part of the contract and stay open.
