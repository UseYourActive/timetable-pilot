"""Parses the timetables downloaded by fetch.py into cells.

Each page is an Excel-exported table: a day label column, then two columns per academic hour
(13 hours, 7:15-20:00). A day has six table rows, three per subgroup (а, б). A cell's text sits in
several stacked rows (subject / teacher / room), so cells are grouped per day by column range.

Usage: python -I tools/umo/parse.py [in_dir]   -> writes cells.json next to the pages
"""
import html
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

MARKER = re.compile(r"\d\d?,\d\d")
LABEL = re.compile(r"^(\d+[аб]\)|л\.|с\.у\.|л\.у\.|ССП|Уч\.|к\.пр|\(|спорт|Спорт)", re.I)
DAYS = ["понеделник", "вторник", "сряда", "четвъртък", "петък", "събота"]


class Table(HTMLParser):
    """Collects rows of (text, colspan, rowspan, css class) cells of the timetable table."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows, self.cell, self.in_cell = [], None, False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "tr":
            self.rows.append([])
        elif tag == "td" and self.rows:
            self.cell = {
                "text": "",
                "colspan": int(a.get("colspan", 1) or 1),
                "rowspan": int(a.get("rowspan", 1) or 1),
                "cls": a.get("class", ""),
            }
            self.in_cell = True
        elif tag == "br" and self.in_cell:
            self.cell["text"] += " "

    def handle_endtag(self, tag):
        if tag == "td" and self.cell is not None:
            self.cell["text"] = re.sub(r"\s+", " ", self.cell["text"].replace("\xa0", " ")).strip()
            self.rows[-1].append(self.cell)
            self.cell, self.in_cell = None, False

    def handle_data(self, data):
        if self.in_cell:
            self.cell["text"] += data


def grey_classes(page):
    """CSS classes with a grey background (even-week cells)."""
    grey = set()
    for name, body in re.findall(r"\.(xl\d+)\s*\{([^}]*)\}", page):
        m = re.search(r"background:\s*(#[0-9A-Fa-f]{6}|silver)", body)
        if m and m.group(1).upper() in ("#C0C0C0", "SILVER", "#BFBFBF", "#D9D9D9", "#A6A6A6", "#808080"):
            grey.add(name)
    return grey


def grid(rows):
    """Places cells on a row/column grid, honouring rowspan and colspan."""
    taken, placed = {}, []
    for r, row in enumerate(rows):
        c = 0
        for cell in row:
            while (r, c) in taken:
                c += 1
            for dr in range(cell["rowspan"]):
                for dc in range(cell["colspan"]):
                    taken[(r + dr, c + dc)] = True
            placed.append(dict(cell, row=r, col=c))
            c += cell["colspan"]
    return placed


def parse(page):
    t = Table()
    t.feed(page)
    grey = grey_classes(page)
    cells = grid(t.rows)
    header = {}
    head = [c for c in cells if c["row"] == 0 and c["text"]]
    texts = [c["text"] for c in head]
    # Header: year, semester, title, course, [stream], specialty, group
    if len(texts) >= 6:
        header = {"year": texts[0], "semester": texts[1], "course": texts[3], "group": texts[-1],
                  "specialty": texts[-2], "stream": texts[4] if len(texts) >= 7 else ""}
    day_rows = [c for c in cells if c["col"] == 0 and c["text"]]
    day_rows = [c for c in day_rows if c["text"].lower() in DAYS or re.match(r"\d\d\.\d\d\.\d{4}", c["text"])]
    hour_row = next((c["row"] for c in cells if c["text"] == "ден/час"), None)
    out = []
    for i, day in enumerate(day_rows):
        start, end = day["row"], day["row"] + day["rowspan"]
        half = (end - start) // 2 or 1
        blocks = {}
        for c in cells:
            if start <= c["row"] < end and c["col"] > 0 and c["text"] and not MARKER.fullmatch(c["text"]):
                rel = c["row"] - start
                key = (c["col"], c["colspan"], 0 if rel < half else 1)
                b = blocks.setdefault(key, {"rows": set(), "lines": [], "grey": False})
                b["rows"].update(range(rel, rel + c["rowspan"]))
                b["lines"].append((c["row"], c["text"]))
                b["grey"] |= c["cls"] in grey
        for (col, span, part), b in list(blocks.items()):
            other = blocks.get((col, span, 1))
            # A lecture continues into row б (teacher, room); a new class there starts with a label.
            if part == 0 and other is not None and not LABEL.match(sorted(other["lines"])[0][1]):
                b["rows"] |= other["rows"]
                b["lines"] += other["lines"]
                b["grey"] |= other["grey"]
                del blocks[(col, span, 1)]
        for (col, span, part), b in blocks.items():
            rows_ = sorted(b["rows"])
            sub = "*" if rows_[0] < half <= rows_[-1] else ("а" if rows_[-1] < half else "б")
            out.append({
                "day": day["text"],
                "subgroup": sub,
                "startHour": (col + 1) // 2,
                "hours": (span + 1) // 2,   # an odd span sits next to a "13,30"/"12,45" marker
                "offGrid": span % 2 == 1,
                "text": " / ".join(t for _, t in sorted(b["lines"])),
                "grey": b["grey"],
            })
    notes = [c["text"] for c in cells if c["text"].startswith(("1.", "2.", "3.")) or c["text"].startswith("Забележка")]
    return {"header": header, "cells": out, "notes": notes, "hourRow": hour_row}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "data/umo/zimen")
    index = json.loads((src / "index.json").read_text(encoding="utf-8"))
    result = []
    for item in index:
        page = (src / item["file"]).read_text(encoding="utf-8")
        result.append(dict(item, **parse(page)))
    (src / "cells.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(result)} timetables, {sum(len(r['cells']) for r in result)} cells")


if __name__ == "__main__":
    main()
