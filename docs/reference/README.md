# Reference timetables

Official timetables for 2026/2027, winter semester. They are the source of truth for the layout.

Full-time, СИТ course III, stream VI, group 1. The layout of the application follows this sheet:

![Official timetable of СИТ course III](example-timetable.png)

Part-time, ИМ (Индустриален мениджмънт) course I, group 1, first of three weeks. The rows are dates instead of weekdays:

![Official part-time timetable of ИМ course I, week 1](example-part-time-im-course-1-week-1.png)

More sheets: СИТ [course I](example-full-time-sit-course-1.png), [course II](example-full-time-sit-course-2.png) and [course IV](example-full-time-sit-course-4.png); ИМ [week 2](example-part-time-im-course-1-week-2.png) and [week 3](example-part-time-im-course-1-week-3.png).

## What they show

**Full-time (one repeating week)**
- Stream (поток) is **VI** for СИТ in courses I, II, III and IV, so it looks like a fixed code per specialty or faculty, not per course.
- Lectures span both subgroup rows; labs sit in their subgroup's row, as already implemented.
- Elective lectures for part of a group sit in one subgroup row with teacher and room on one line ("л. ОКС - доц. Радков - 301М", "л. ИИИ - проф. Вълчанов - 417Е", course IV).
- A class can change teacher mid-term in the same slot: "л. ОК (1-8с.) гл. ас. д-р Бойчев (9-15с.) гл. ас. д-р М. Ангелов" (course II). Rows with weeks 1-8 and 9-15 are one cell.
- Odd/even weeks appear for an optional subject: "(нечетна седмица) с.у. УСП - фак. дисциплина"; the even-week half of the cell is grey. Note 2 marks the subject as optional ("факултативна").
- Small "12,45" / "13,30" cells mark a class that ends at 12:45 or starts at 13:30 inside the 12:15–13:00 / 13:15–14:00 header columns.
- **Class length:** course IV classes are **2 academic hours** (e.g. "л. МА" 11:15–12:45, "л. ИИ" 13:30–15:00), not 3 as R2 says. Course I has a 3-hour seminar ("с.у. Математика 1 ч." 15:15–18:00). "1 ч." / "3 ч." in names means part (част), not hours.
- "ССП" ("ССП 1 ч." course I, "ССП - 3ч." course II) is a whole-group class with no teacher or room, sometimes before other classes of the day.
- More room names: 103/104/207/304/401 ТВ, 301 М, 417 Е, 606 Е, 207IE (likely 207 Е), НУК 316/422/428.

**Dated sheets (ИМ, part-time)**
- Rows are calendar dates (31.08–19.09.2026, Monday–Saturday) instead of weekdays; no stream column.
- 07.09.2026 is entirely grey: the holiday for 6 September (a Sunday in 2026) moved to Monday.
- Blocks of 3 academic hours are common (8:15–11:00, 14:15–17:00), with 2-hour blocks at 11:15–13:00 and 17:15–19:00; the 13:15–14:00 hour is the break.
- Some labs start at 8:45 or end at 19:30 ("8,45", "19,30" markers): 135-minute labs shifted off the hour grid.
- More rooms: НУК 236/323/420/421, 512 Е, 114 М (the data says "114 МФ").
