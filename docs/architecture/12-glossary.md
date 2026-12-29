# 12. Glossary

| Term | Meaning |
| --- | --- |
| Perfokarta | The export of the study plans of TU Varna (`data/ai-sit.json`); fields in the [data dictionary](../data-dictionary.md) |
| Dataset | One imported perfokarta with its summary and warnings |
| Weekly class (`Lesson`) | One class of a discipline for a group in a week; the planning entity of a timetable |
| Timeslot | A day and a start hour of the [time grid](../spec.md); part-time classes have dated timeslots ([ADR 0015](../decisions/0015-part-time-dated-timeslots.md)) |
| Academic hour | The unit of the time grid |
| Weekly rhythm | Every, even or odd week (F4, `WeekParity`) |
| Group, subgroup, stream | Students who attend together; a lecture joins several groups |
| Rule (constraint) | A planning condition with a level and a weight ([spec](../spec.md), [ADR 0008](../decisions/0008-constraints-as-strategies.md)) |
| Hard, soft, off | Levels of a rule: must hold (else the result is invalid); lowers the quality; not checked |
| Score | The weighted sum of broken rules per level, given by Timefold |
| Run (`timetable`, `exam_schedule`) | One solving of a dataset; draft, published or cancelled ([flows](flows.md#life-of-a-timetable)) |
| Pin | A class fixed by hand that re-solving does not move, unless its room or time is no longer allowed (a closed room) |
| Substitution | A dated absence of a teacher and its replacement |
| Exam session | A regular or resit period with its days and minimum gaps ([ADR 0012](../decisions/0012-exam-planning-model.md)) |
| Sheet | One page of the official timetable layout: academic year, semester, course, stream, specialty and group |
| Outbox event | A row of `outbox_event` written with a solved run, a saved move by hand, changed dates or a class recorded as not held on a date; the `planning-finished` event, `exam-planning-finished` for an exam schedule ([ADR 0009](../decisions/0009-export-service-and-event.md)) |
| Exporter | A class that turns a finished run into a file of one format |
| Realm | The Keycloak configuration `timetable` with its roles `admin` and `staff` |
