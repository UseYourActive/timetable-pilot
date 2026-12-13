# Official timetables from umo.tu-varna.bg

**How the site works.** http://umo.tu-varna.bg/index.php?option=com_razp_zimen_sem&Itemid=30 is one
form ("Търсене на седмичен разпис - зимен семестър"). It POSTs to `...&Itemid=28` with:

| Field | Values |
| --- | --- |
| `spec` | specialty id, e.g. 21 = СИТ, 76 = СИТ-АЕО (English), 100 = КС, 20 = КСТ, 25 = ИМ; `-задочно` = part-time, `-АЕО` = English-taught |
| `kurs` | 1–5 (6 = "Всички" returns nothing) |
| `grupa` | 1–10 |

The answer is an Excel-exported HTML table, the same sheet as the PNGs in `docs/reference/`, or
the bare form when that group has no timetable. Each academic hour is two table columns; "12,45"
and "13,30" cells mark the normal 12:45 end and 13:30 start inside the even-hour header.

**Tools** (Python 3, standard library only):

```
python -I tools/umo/fetch.py   data/umo/zimen   # download every timetable (resumes; ~300 pages, slow, polite)
python -I tools/umo/parse.py   data/umo/zimen   # -> cells.json: day, subgroup, start hour, hours, text, grey
python -I tools/umo/analyze.py data/umo/zimen   # statistics behind docs/reference/umo-findings.md
```

The raw pages are not committed (35 MB); `index.json` and `cells.json` are.
