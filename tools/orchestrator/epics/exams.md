## The whole picture
Planning exams is a different problem from planning weekly classes. An exam happens once, on a date; students need days to prepare between two exams; and teachers have wishes for days and hours. The annotation asks for regular and resit sessions, with their own minimum number of days for full-time and part-time students. So exams have their own model and rules, but the same life for the user: enter, generate, understand, publish.

## Goal
Regular and resit exam sessions are planned, checked and published like weekly timetables (F8, F9).

## Who benefits
- **Students**, who get enough days between their exams.
- **Teachers**, whose wishes for days and hours are taken into account.
- **Staff**, who no longer search for free rooms and dates by hand.

## What it contains
1. **The model:** what a session, an exam and a slot are, and which rules hold (#33).
2. **The solver** for regular and resit sessions (#34).
3. **Wishes of teachers:** preferred, unwanted and impossible times (#36).
4. **Storage and API:** import, generate, explain, publish, cancel (#37).
5. **The screens** (#39): settings of a session, progress, the schedule by date, group and teacher, broken rules and ignored wishes.

## Already there
Everything in the server. The solver was tested with the official full-time session of 438 sittings: every exam is placed, no hard rule is broken, and groups have no fewer days between exams than in the published schedule. The screens of #39 are what is left.

## Not part of it
- Marks, registration for exams, or which student may sit an exam.
- Invigilators other than the examiners.
- Moving a single exam by hand.

## Done when
- Staff can do everything in the browser: enter a session, generate it, see broken rules and ignored wishes, publish and cancel.
- Visitors see only published schedules.
- The minimum number of days can be set separately for full-time and part-time students.
- The goals of Q006 hold in CI.

## Depends on and affects
Uses the rooms, teachers and groups of the weekly import. The screens need login and roles (#27). The non-teaching days of #47 apply to exams too.

## Risks and open questions
The published schedules leave ten questions (E1-E10), such as the length of an exam and the official minimum of days. Each has a working value, so nothing waits. An answer changes a setting, not the model.

## Where to read more
- [Exam planning rules E1-E15]({main}/docs/specs/exams/exam-planning.md)
- [ADR 0012: exam planning model]({main}/docs/decisions/0012-exam-planning-model.md)
- [Findings in the official exam schedules]({main}/docs/reference/exam-findings.md)
- [Q006 Exam solver quality]({main}/docs/quality/Q006-exam-solver-quality.md)
- [Open questions E1-E10]({main}/docs/open-questions.md)
