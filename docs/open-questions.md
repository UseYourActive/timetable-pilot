# Open questions

Questions that no source answers. Each has the value the system uses until somebody answers it, so work never
waits. Answers go in the last column, and the rule or setting is changed with them.

## Exams

What is already known comes from the official schedules: see the [exam findings](reference/exam-findings.md).

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| E1 | How long is an exam? The sheets show only the start | 2 hours, the shortest time between two starts in one room | teachers, УМО | Author, 2026-12-31: 2 hours. |
| E2 | Is there an official minimum number of days between two exams of a group? | 4 days for both study forms; almost all published exams keep it | УМО | |
| E3 | How many students sit an exam? | 30 per group; for resits the teacher's room is taken as large enough | departments | Author, 2026-12-31: 30 per group stays. Groups often sit the same discipline on different days, and at resits students of other streams and years may join. |
| E4 | Full-time resits are published per teacher, one time for all their exams. Should we do the same? | yes | УМО | |
| E5 | May two different exams share a room at the same hour? It happens 20 times in the official schedule | no, unless staff mark them as one shared sitting | УМО | |
| E6 | Do teachers send wishes for exam days today, and how? The annotation asks for this feature | staff enter them in the system | teachers, УМО | |
| E7 | Do the summer and yearly resit sessions follow the same rules? They are not published yet | yes, with their own dates | УМО | |
| E8 | On which weekdays may part-time exams be held? 95% of the published ones are on Fridays and Saturdays | Fridays and Saturdays for the part-time session | УМО | |
| E9 | Part-time exams are published per specialty and course, without groups. Does the whole course sit together? | yes, one group per course; the lookup of a student's exams by faculty number (`getStudentExams`, #493) relies on it too and matches part-time students by specialty and course | УМО | |
| E10 | How much is a teacher's wish worth against spreading a group's exams? | an unwanted time costs 10, a preferred one earns 5 (soft; spread costs 2 per day short, a second exam a day 3) | УМО, teachers | |
| E11 | Does УМО move the weekly class when a part-time exam needs its room or its teacher? The official schedule has such a clash in 7 of 186 weekday exams | no, the exam gives way: for a room always (E17, hard), for a teacher when possible (E18, soft) (#902) | УМО | |

## Students

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| D1 | F10 asks for a personal timetable by faculty number. Neither the perfokarta export nor the published УМО data link a faculty number to a group. Who can provide a list of faculty number, specialty, course and group? | a separate list is imported by staff (format in data-dictionary.md, `PUT /api/datasets/{id}/students`, ticket #42, tested with `data/synthetic/students.csv`); ФИ-20 in thesis section 3.1 | УМО, student office | Owner, 2026-12-28: made-up students for now; there is no reason yet to use real ones. |
| D3 | Are the calendar steps on the public page (#45) still the menu names of Google Calendar („Други календари“ → „От URL адрес“), Outlook on the web („Добавяне на календар“ → „Абониране от уеб“) and Teams (shows the Outlook calendar of the same account)? The menus change often, and the steps were written from the vendors' help pages, not tried by hand with a public address | the steps as written on 2026-12-26 | anyone with the three programs and the deployed server | |
| D2 | F11 filters by department and faculty, but the perfokarta names them only for a teacher (`departmentName`, `facultyName`), not for a specialty or group. Is a specialty's timetable "of a department" when its teachers belong to it, or does the specialty belong to a department? | the teacher's department and faculty: the filter keeps the classes of those teachers (ticket #43) | УМО, faculty office | |
| D4 | May we have the perfokarta exports of the other departments, in the format of `data/ai-sit.json`? Our only real export holds the 27 teachers of the department СИТ, so subjects taught by other departments (mathematics, physics, languages) are missing and most sheets look almost empty. | `data/umo/zimen-export.json`: the whole university, full-time only, rebuilt from the official timetables. It has no departments, commitments or multimedia needs, and many names are placeholders. When a timetable holds the classes of one to five departments, „Разписи“ and „Моят разпис“ name them in a note and say that the others are not imported (#498; the limit is `MAX_DEPARTMENTS` in `frontend/src/components/CoverageNote.tsx`) | УМО, departments, supervisor | |

## Publication

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| P1 | May several timetables of the same data be published at once (for example per faculty)? | no: publishing one cancels the older published one of the same dataset | УМО | |
| P2 | May a draft be discarded (cancelled) without being published, and may a cancelled one be published again? | no to both, as in the state diagram; a new run is generated instead | УМО | |
| P3 | May the sample of `data/` (perfokarta export of the faculty) be imported and a timetable of it be published on the public server (#170), so that visitors see a published timetable at once? | since #353 the installation publishes it once (`deploy/sample.sh`); `TIMETABLE_SAMPLE=0` leaves it out | owner, УМО | Owner, 2026-12-28: yes, the sample may be published on the public server, with made-up students. |

## Commitments in the perfokarta (R11)

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| C1 | Are the hours of a „ДРУГА ЗАЕТОСТ“ entry meant as busy or as wanted? In `data/ai-sit.json` 14 of 27 teachers have such entries with a note, and some notes ask for exactly these hours | busy, unless staff decide „Не е заетост“ for the entry on „Преподаватели“ (#899, #900) | УМО | |

## Absence of a teacher

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| A1 | How does the university handle the absence of a teacher today (a substitute, a make-up class, or the class is not held), and who decides? | staff mark the class as not held on that date (#886); substitutes, make-up classes and part-time classes are not recorded | УМО | |

## Security

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| S1 | Every login token carries the Keycloak admin-API audience (`kc-admin-api`, ADR 0010), so a leaked administrator token reaches the whole admin API. Should role calls get a narrow admin-API token by token exchange instead? | the default scope stays; tokens live in memory for 5 minutes and are never logged | maintainer | |
| S2 | Five wrong guesses block an account for 15 minutes, the administrator's too, and anyone who knows the name can repeat it. Is that acceptable? | yes for staff; administrators are not locked by guesses from other addresses (#352, ADR 0010) | maintainer, УМО | Owner, 2026-12-28: yes for staff, no for administrators. Wrong guesses of somebody else must not lock an administrator out. Done in #352. |
| S3 | The web client has no login screen yet (out of scope of #26), so it now sees only published timetables and gets `401` for drafts, input data and settings. | staff use the API with a token until the login screens are built | maintainer | Answered by #27: the client has a login, pages by role and publishing. |
| S4 | The HTML export is a plain link, so the browser sends no token: staff get `401` when they export a draft; published ones work for everybody. Should the client download drafts through the typed client instead? | staff publish first or call the export with a token | maintainer | |

## Thesis document

| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| T1 | Must help from software tools with writing the text be declared, and how? | the way of working is described truthfully; the author decides on the declaration before handing in | supervisor | |
| T2 | What are the exact six points of the approved assignment? The chapter titles must equal them | the titles of the template | author | Assignment of 2026-10-12, to be handed in by **2027-01-08**. Title: „Проектиране и реализация на система за автоматично съставяне на учебни разписания във висше училище“. Chapters: Увод; Анализ на проблема и избор на технологии; Проектиране на системата; Реализация на системата; Тестове и резултати; Заключение. They equal those of the template. |
| T3 | Are appendices Б (manual) and В (additional material) wanted? | both are prepared | supervisor | Author, 2026-12-31: yes, both stay in; the supervisor reviews the document anyway. |
| T4 | Can a draft that is public on GitHub cause trouble in the plagiarism check? | the draft is public like the rest of the repository | supervisor | Author, 2026-12-31: no. |
| T5 | Which standard for the list of sources does the department use? | the examples in the template | supervisor | Author, 2026-12-31: as in the template. |
| T6 | How does УМО make the timetable today: with which tool, how many people, how long does one semester take, how do changes from the departments arrive, and do the departments send УМО the perfokarta? | section 2.1 describes what the published sources show and, as told by the author, that the work is done by hand; the open part is marked with `[АВТОР: …]` | author, УМО | Author, 2026-12-31: everything is done by hand, which is why the system is built. Still open: how many people, how long, how changes arrive, and whether УМО works from the perfokarta. |
| T7 | Which article and paragraphs of the rules of the university say how exam schedules are made, and at which address is the document published? | section 2.1 cites them; see the [exam findings](reference/exam-findings.md) | author | Found on 2026-12-29: чл. 11, ал. 3 (five sessions) and ал. 5 (УМО makes the schedule, the vice-rector approves it); the address is in `thesis/sources.md`. |
| T8 | How many staff members will use the system at the same time? | a small number (section 3.1, the paragraphs after the table of non-functional requirements) | author, УМО | Author, 2026-12-31: a small number. |
| T9 | Which design decision was the hardest and why, and what would the author do differently today? | the place in section 3.3 is marked with `[АВТОР: …]` | author | |
| T10 | How long may the presentation at the defence take, and is the demonstration part of that time? | 10 minutes with a demonstration of 2 minutes inside (`thesis/presentation`) | supervisor | |

## Contact

The planning office publishes its contacts at [umo.tu-varna.bg](http://umo.tu-varna.bg/) (sector „Планиране на учебната дейност“).

## Rules per faculty
| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| FR1 | Do faculties need planning rules of their own, for example another daily limit of hours, other weights for gaps, or other start hours and breaks? (asked by the owner, 2026-12-29) | the same rules and weights for the whole university; only the daily limit (R6, `timetable.daily-hours.limits`), the maritime rules (R3, R4) and the length of classes differ, by specialty and course | УМО, faculty offices | |
| FR2 | Which faculty does each specialty belong to? The perfokarta names a faculty only for a teacher (see D2), so a rule per faculty cannot be applied yet | not known; exceptions are listed by specialty | УМО, faculty offices | |
| FR3 | Which rule holds when students of two faculties share a class, or a teacher teaches in two? | not decided; with one set of rules the question does not come up | УМО | |

## Buildings (R19, withdrawn)
| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| B1 | Which buildings (НУК, Е, М, ТВ, УПБ) are too far apart for the 15-minute break between two classes, and which are so close that a change does not matter? | no rule looks at buildings | УМО | Author, 2026-12-31, closed: R19 is withdrawn, because the rule makes no sense for the university (#1003), so the distances are not needed |

## Daily hours of teachers (R20)
| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| TD1 | Does the planning office have a limit for the academic hours a teacher may teach on one day, and does it differ by position or department? No written rule was found; the official timetable of one semester never plans more than 8 | 8 academic hours for every teacher, as a preference (R20, `teacher-daily-hours`, `timetable.daily-hours.teacher-limit`, #996) | УМО | |

## Joined classes (R2, R3)
| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| JC1 | Does a class that groups with a 15-week and a 10-week term attend together (maritime or final year with others) really go on in weeks 11 to 15 for the longer term? The official sheets mark "(1-10 седм.)" only on classes of the short-term programmes | yes: it runs until the longest term ends, and the groups with the shorter term leave after week 10 (ticket #529) | УМО | |

## Part-time planning (R9)
| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| R9a | Part-time rows have no hours field; how many sessions does a row with weeks "1-7" mean? | one 3-hour block per week of the range (7 blocks) | УМО | |
| R9c | Are part-time students separate groups from the full-time groups with the same label ("1а")? | yes: their specialty carries " (задочно)", so they have their own sheets and no clash with full-time groups | УМО | |
| R9d | Which period is planned when staff have not chosen one? | 31.08–19.09.2026, as on the official sheets (`timetable.part-time.*`); a saved one from Settings wins | УМО | |
| R9b | Which dates are holidays in the part-time period? | the non-teaching days of the academic calendar (#47) in the period; 07.09.2026 as on the official sheet; Sundays never | УМО | |
| R9e | A teacher gives the same part-time lecture (discipline, course, weeks) to several specialties (sample: "Програмиране и използване на компютри", nine specialties). One stream or a session each? | one stream: the lecture is held once for all of them; labs and seminars stay one per row | УМО | |
| R9f | Does a full-time class clash with a part-time date before the term starts? | no: a date meets a weekly class only in a term week it runs in (`timetable.term.start-date`, week 1 = the week of 14.09.2026) | УМО | |
| R9g | May a part-time class run across the 13:15–14:00 break? On `example-part-time-im-course-1-week-1.png`, 31.08.2026 has Математика at 13:15–16:00 and ММИ at 16:15–18:00, while every other date keeps the break free | no: the break stays free and 3-hour blocks start at 8:15 or 14:15 (ticket #46) | УМО | |

## Academic calendar (F6)
| # | Question | Used until answered | Who may know | Answer |
| --- | --- | --- | --- | --- |
| AC1 | Which other days does the university keep free (rector's days, vacations, 8 December)? | none beyond the public holidays; staff add them on the settings page | УМО | |
| AC2 | A fixed holiday on a weekend whose next working day is already free (1 May 2027 is Holy Saturday, 3 May Easter Monday): which day is free? | the next working day that is not already free (4 May 2027); the government decides it each year | Council of Ministers decision of the year | |
