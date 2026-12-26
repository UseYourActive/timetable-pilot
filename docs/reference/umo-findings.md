# What the official timetables say (winter semester 2026/2027)

Source: all 298 timetables published on umo.tu-varna.bg on 2026-12-13 (67 specialties, 182
full-time incl. English-taught, 116 part-time), downloaded and parsed with `tools/umo/`.
Raw numbers: [umo-analysis.txt](umo-analysis.txt).

## Class length (R2, R3)

- Full-time classes are **2 academic hours** in every course: 83% in course 1, 98% in course 2,
  97% in course 3, **93% in course 4**. (Most remaining course 1 cells are 3-hour labs/seminars
  and multi-hour practice blocks.)
- **3-hour classes are the maritime exception:** Корабоводене (КВ, and КВ-АЕО) has every course 4
  class at 3 hours and about half of course 3. Other maritime-related programmes (КММ, КТМ) stay at
  2 hours.
- So R2 as written ("course 4 takes 3") does not match practice; R3 does, for Корабоводене.
- **Weeks 1–10** is written on the sheet ("(1-10 седм.)") for 10 of 12 course 4 classes of КВ,
  2 of course 3 КВ, and 2 classes of ЕЕ course 4. Course 4 of СИТ, КС and others is not marked.

## Sport (ССП, R8)

- Only **courses 1 and 2** (3 stray cells in course 3), always **one 2-hour class a week**.
- All groups of one specialty and course have sport **at the same time** (78 of 81).
- The official sheets do **not** keep sport last: another class follows it in 78 of 100 cases.
  (Decision 2026-12-13: the pilot keeps R8 — sport last — anyway.)
- "ССП 1 ч." / "ССП - 3ч." means part 1 / part 3 (semester of the course), not hours.

## Odd/even weeks, optional subjects, week ranges

- Every other week is common: 262 odd-week and 248 even-week cells, 255 grey cells. Written as
  "(нечетна седмица)", "(неч. седм.)", "(четна седмица)" before the class.
- Optional subjects say "фак. дисциплина" (41 cells); notes say they follow a separate schedule.
- Week ranges in the cell, 74 times: "(1-7с.)", "(8-15с.)", "(1-8с.)", "(9-15с.)", "(1-10 седм.)".
  Halves of the term share one slot, sometimes with a different teacher or room per half.

## Start times

- Classes start at period starts (7:15, 9:15, 11:15, 13:30, 15:15, 17:15) in 97% of cells (2495 of 2567 full-time cells, counted by `tools/thesis/charts.mjs --numbers`: academic hours 1, 3, 5, 7, 9 and 11).
- The rest are mostly **3-hour classes at 8:15–11:00** (36) and **14:15–17:00** (28): a 3-hour
  class is often centred in the morning or afternoon instead of starting at 7:15 or 13:30.

## Rooms

- 222 distinct room spellings. Buildings: НУК, Е, М, ТВ (and УПБ for practice). The room is
  **114 М** ("114 МФ" in the perfokarta data is the same room).
- "264ПМС" / "103ПМС" are not rooms: they refer to government decrees 264 and 103 (the
  Bulgarian-language course "БЕ" for foreign students).

## Stream (поток)

- A Roman numeral per specialty, shared by specialties that attend lectures together: СИТ and
  КС are VI, КСТ and ИИ are V, all English-taught (-АЕО) programmes VIII. Part-time sheets have
  no stream. The sheets mix Latin "I" and Cyrillic "І".
