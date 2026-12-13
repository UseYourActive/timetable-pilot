"""Statistics over the parsed official timetables, to answer the open questions in PROGRESS.md.

Usage: python -I tools/umo/analyze.py [in_dir]   (reads cells.json from parse.py)
"""
import collections
import json
import re
import sys
from pathlib import Path

SPORT = re.compile(r"\bССП\b|спорт", re.I)
ROOM = re.compile(r"(НУК\s*\d+|\d+\s*(?:ТВ|TB|Е|E|М|M|МФ|ЕТ)\b|\d+[А-ЯA-Z]{1,3}\b)")


def full_time(t):
    return "задочно" not in t["name"]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "data/umo/zimen")
    data = json.loads((src / "cells.json").read_text(encoding="utf-8"))
    ft = [t for t in data if full_time(t)]
    pt = [t for t in data if not full_time(t)]
    print(f"Timetables: {len(data)} ({len(ft)} full-time incl. АЕО, {len(pt)} part-time)")
    print(f"Specialties: {len({t['name'] for t in data})}")

    print("\n== 1. Class length (academic hours) per course, full-time ==")
    for kurs in range(1, 6):
        lengths = collections.Counter(
            c["hours"] for t in ft if t["kurs"] == kurs for c in t["cells"] if not SPORT.search(c["text"]))
        if lengths:
            total = sum(lengths.values())
            print(f"  course {kurs}: " + ", ".join(f"{h}h {n} ({100 * n // total}%)" for h, n in sorted(lengths.items())))
    print("  3-hour classes in course 4, by specialty:")
    by_spec = collections.Counter()
    all_spec = collections.Counter()
    for t in ft:
        if t["kurs"] == 4:
            for c in t["cells"]:
                all_spec[t["name"]] += 1
                if c["hours"] >= 3:
                    by_spec[t["name"]] += 1
    for name in sorted(all_spec):
        print(f"    {name}: {by_spec[name]}/{all_spec[name]}")

    print("\n== 2. Sport ==")
    sport = [(t, c) for t in ft for c in t["cells"] if SPORT.search(c["text"])]
    print("  courses:", dict(collections.Counter(t["kurs"] for t, _ in sport)))
    print("  hours:", dict(collections.Counter(c["hours"] for _, c in sport)))
    print("  texts:", dict(collections.Counter(re.sub(r"\s+", " ", c["text"]) for _, c in sport).most_common(8)))
    last = not_last = 0
    examples = []
    for t, c in sport:
        later = [o for o in t["cells"] if o["day"] == c["day"] and o["startHour"] > c["startHour"]
                 and (o["subgroup"] == "*" or c["subgroup"] == "*" or o["subgroup"] == c["subgroup"])]
        if later:
            not_last += 1
            if len(examples) < 6:
                examples.append(f"{t['name']} {t['kurs']}k gr{t['grupa']} {c['day']} {c['startHour']}: then {later[0]['text'][:40]}")
        else:
            last += 1
    print(f"  last class of the day: {last}, followed by another class: {not_last}")
    for e in examples:
        print("   ", e)
    slots = collections.defaultdict(set)
    for t, c in sport:
        slots[(t["name"], t["kurs"])].add((c["day"], c["startHour"]))
    same = sum(1 for k, v in slots.items() if len(v) == 1)
    print(f"  specialty+course with all groups' sport at one time: {same} of {len(slots)}")
    per_week = collections.Counter(
        sum(c["hours"] for c in t["cells"] if SPORT.search(c["text"])) for t in ft if t["kurs"] in (1, 2))
    print("  sport hours a week per course-1/2 group:", dict(sorted(per_week.items())))

    print("\n== 3. Odd/even weeks, optional subjects, week ranges ==")
    cells = [(t, c) for t in ft for c in t["cells"]]
    odd = [c for _, c in cells if re.search(r"нечет|неч\.", c["text"], re.I)]
    even = [c for _, c in cells if re.search(r"(?<!не)четна|(?<!не)чет\.", c["text"], re.I)]
    grey = [c for _, c in cells if c["grey"]]
    optional = [c for _, c in cells if re.search(r"фак\.|факулт|избираем|по избор", c["text"], re.I)]
    weeks = [c for _, c in cells if re.search(r"\(\d+\s*-\s*\d+\s*с", c["text"])]
    print(f"  cells: {len(cells)}; odd-week {len(odd)}, even-week {len(even)}, grey {len(grey)}, "
          f"optional {len(optional)}, with week ranges {len(weeks)}")
    for c in (odd[:3] + optional[:3] + weeks[:4]):
        print("   ", c["text"][:110])

    print("\n== 4. Start hours, full-time (1,3,5,7,9,11 = period starts) ==")
    starts = collections.Counter(c["startHour"] for _, c in cells)
    print("  ", dict(sorted(starts.items())))
    odd_starts = [(t, c) for t, c in cells if c["startHour"] not in (1, 3, 5, 7, 9, 11)]
    for t, c in odd_starts[:8]:
        print(f"    {t['name']} {t['kurs']}k {c['day']} hour {c['startHour']} x{c['hours']}: {c['text'][:60]}")

    print("\n== 5. Rooms ==")
    rooms = collections.Counter()
    for _, c in cells:
        for r in ROOM.findall(c["text"]):
            rooms[re.sub(r"\s+", "", r.upper())] += 1
    print(f"  distinct room spellings: {len(rooms)}")
    print("  ", ", ".join(f"{r}({n})" for r, n in rooms.most_common(80)))
    print("  rooms with 114:", [r for r in rooms if r.startswith("114")])

    print("\n== 6. Stream (поток) per specialty ==")
    streams = collections.defaultdict(set)
    for t in data:
        streams[t["name"]].add(t.get("header", {}).get("stream", ""))
    print("  ", "; ".join(f"{k}: {'/'.join(sorted(v))}" for k, v in sorted(streams.items())))

    print("\n== 7. Notes under the grid ==")
    notes = collections.Counter(n for t in data for n in t["notes"] if not n.startswith("Забележка"))
    for n, k in notes.most_common(12):
        print(f"   {k}x {n[:120]}")


if __name__ == "__main__":
    main()
