## The whole picture
The simple case is a full-time group whose week repeats fifteen times. Reality has exceptions: part-time students come for a few weeks and study on fixed dates, holidays fall into the term, and teachers have days on which they cannot or do not want to teach. A plan that ignores this has to be corrected by hand afterwards. This epic teaches the planner these three things.

## Goal
The plan respects what is special: part-time classes on dates, holidays, and when teachers can and want to teach (F6).

## Who benefits
- **Part-time students**, whose classes fit into the weeks they are there.
- **Teachers**, whose free days are respected and whose wishes count.
- **Staff**, who enter an exception once instead of correcting every timetable.

## What it contains
1. **Part-time planning between two dates** (#46), in the blocks of the official part-time sheets.
2. **The academic calendar** (#47): holidays and other non-teaching days in one list, used for part-time planning, exams and calendar files.
3. **Availability and wishes of teachers** (#49): impossible (hard rule), unwanted or preferred (soft rule), entered by staff. Ignored wishes are shown with the result.

## Already there
Part-time planning works with a start and an end date, never on Sundays or holidays. Holidays still come from the configuration; #47 makes them a list that staff can edit. Fixed commitments of teachers from the import already block their time (R11). Wishes for exams have their own rules in the exam planner.

## Not part of it
- Understanding wishes written as free text (R14). Staff enter them in a form.
- Teachers entering their wishes themselves.
- Moving a missed class to another day after a holiday.

## Done when
- No part-time class, exam or calendar entry falls on a non-teaching day.
- Nothing is planned when a teacher cannot teach, and every ignored wish is listed in the explanation.
- Staff can enter holidays, availability and wishes without changing a file.
- The Bulgarian public holidays are there from the start.

## Depends on and affects
The holidays are used by exams (#39) and calendar files (#40). Entering data needs login and roles (#27). New rules change the score, so they are measured on the sample before the merge.

## Risks and open questions
- Many impossible hours can leave no valid timetable. The report about impossible input (#90) should name them.
- Questions R9a-R9g about part-time sheets have working answers taken from the official ones and wait for the planning office.

## Where to read more
- [Part-time grid and rules R9, R11, R14]({main}/docs/spec.md)
- [ADR 0015: part-time dated timeslots]({main}/docs/decisions/0015-part-time-dated-timeslots.md)
- [Open questions R9a-R9g]({main}/docs/open-questions.md)
