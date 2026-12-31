# What the official exam schedules say (winter semester 2026/2027)

Source: the exam pages of [umo.tu-varna.bg](http://umo.tu-varna.bg/), downloaded on 2026-12-25 with
`tools/umo/exams.mjs`, and the student rulebook (Правилник за правата и задълженията на студентите, 2024).
The pages are in `data/umo/exams/html.tar.gz`, the parsed exams in `data/umo/exams/exams.json`.

## Exam days are planned

The rulebook (article on exams, paragraphs 3 to 6) says that the planning office (УМО) prepares a schedule for
every session. There are five sessions a year: a regular and a resit session after each semester, and one yearly
resit session. A student may sit each exam three times a year: regular, resit and yearly resit.

## What is published

| Session | Dates | Published per | Rows |
| --- | --- | --- | --- |
| Full-time, regular | 11.01 to 30.01.2027 | group: discipline, teacher, date, room, hour | 537 in 182 groups |
| Full-time, resit | 01.02 to 06.02.2027 | teacher: one date, room and hour for all their exams | 222 in 21 departments |
| Part-time, regular | 17.10 to 21.11.2026 | specialty and course, as above | 536 in 111 groups |
| Part-time, resit | 23.11.2026 to 09.01.2027 | the same rows, with a second date | 536 |
| Mid-term tests | weeks 1 to 15 | discipline and week, no date or room | courses 1 to 4 |

The summer sessions and the yearly resit session are not published yet.

## Rules that can be seen in the schedules

| Question | Full-time | Part-time |
| --- | --- | --- |
| Exams of a group in one session | 1 to 5, mostly 3 or 4 | 2 to 7, mostly 4 to 6 |
| Days between two exams of a group | 98.6% are 4 or more; most common 4 to 7 | 94% are 4 or more; two thirds are exactly 7 |
| Two exams of a group on one day | twice in 355 pairs | 8 times in 425 pairs |
| Weekdays | Monday to Saturday (5% on Saturday) | 91% on Saturday, otherwise mostly Friday |
| Start hours | 9 (78%), 13, 11; six rows at 14 | 9 (85%), 13, 11 |
| Resit | in the week after the session | 3 to 80 days after the exam, median 35 |

- **Length:** not written anywhere. Starts in the same room or by the same teacher on one day are at least 2 hours
  apart, so an exam gets a 2-hour slot.
- **Shared exams:** 537 rows are 438 sittings, because up to four groups sit the same exam together.
- **Shared rooms:** 20 times two teachers have the same room, day and hour. The sheets do not say why.
- **Several rooms:** 60 rows name more than one room ("302, 303ТВ") for one exam.
- **Resits of full-time students** start at 9:00 unless the sheet gives another hour.
- **Which disciplines have an exam** follows from the lists. The others end with a continuous grade or a project.

## Mistakes in the published data

- "1 3" is written for hour 13 in six part-time rows; the parser reads it as 13.
- One resit has the date 03.02.2026 instead of 2027. It is kept as published.

## Not in any source

The sheets do not give the numbers of students, the length of an exam or the teachers' wishes for exams. The author answered the first two on
2026-12-31: 30 students per group and 2 hours (E1 and E3 in the [open questions](../open-questions.md)). The wishes are still open (E6).
