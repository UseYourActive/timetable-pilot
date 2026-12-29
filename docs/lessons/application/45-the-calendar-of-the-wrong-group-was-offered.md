---
date: 2026-12-26
---
# The calendar of the wrong group was offered (#45 review)

The public page matched a sheet's calendar by its display name. The calendar export gives the Bulgarian and English groups of a specialty, and every week of a part-time cohort, the same name, so `find` returned one calendar for all of them. The tests had one calendar per name and passed either way. Also, a list that starts as `[]` made the page say "nothing published" while it was still loading.
**Rule:** match server objects by their key, never by a label, and test with two objects that share the label. Keep "not loaded yet" apart from "empty".
