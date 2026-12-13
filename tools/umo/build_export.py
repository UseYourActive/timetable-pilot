"""Builds a perfokarta export (the format of data/ai-sit.json) from the official timetables.

Every full-time class on the sheets becomes perfokarta rows: lectures shared by several groups
at the same time, teacher and room become one union stream; labs and seminars get one row per
subgroup. The sheets name only lecturers, so a lab or seminar is given the lecturer of the same
subject (same specialty and course first), or else an assistant made up per subject and specialty.
Sport (ССП) becomes the export's sportClasses. Course projects (к.пр.) become PROEKT rows.

The result is realistic input for the solver: the whole university's full-time winter semester.

Usage: python -I tools/umo/build_export.py data/umo/zimen/cells.json \\
           timetable-app/src/main/resources/specialties.csv data/umo/zimen-export.json \\
           [timetable-app/src/main/resources/db/migration/V3__rooms_from_official_timetables.sql]

By default classes are not pinned to the room printed on the sheet (the planner chooses any free
room of the right kind and size); --pin-rooms keeps them there. The optional fourth argument writes a Flyway migration adding every room the sheets use that the
catalog lacks: type from how the room is used most, capacity from the largest class held in it.
"""
import collections
import hashlib
import json
import re
import sys

PARITY = re.compile(r"^\(((?:не)?ч\w*\.?)\s*(?:седм\w*|с)?\.?\)?\s*", re.I)
# "(нечетна седмица - 1-9 с.)": parity and a week range in one bracket.
PARITY_WEEKS = re.compile(
    r"^\(((?:не)?ч\w*\.?)\s*(?:седм\w*|с)?\.?\s*[-–]\s*(\d+)\s*[-÷]\s*(\d+)\s*(?:с|седм)\w*\.?\)\s*", re.I)
WEEKS = re.compile(r"^\((\d+)\s*[-÷]\s*(\d+)\s*(?:с|седм)\w*\.?\)\s*", re.I)
SUBGROUP = re.compile(r"^(\d+)\s*([аaбb])\)\s*", re.I)
KIND = re.compile(
    # "л.у." / "с.у." need a lowercase у: "л. УЕЕС" is a lecture of УЕЕС, not a lab.
    r"^((?-i:л\.\s*у)\.?|(?-i:лу)\b|(?-i:с\.\s*у)\.?|(?-i:су)\b|к\.\s*р\.?|к\.\s*пр\.?|л\.|ССП|УП|Учебна практика|Уч\.\s*практика)\s*",
    re.I)
TITLE = re.compile(r"(?<![А-Яа-я])(х\.\s*)?(проф\.|доц\.|гл\.?\s*ас\.|гл\.?(?=\s)|ас\.|д-р|д\.\s*р\.?|преп\.|ст\.\s*преп\.|инж\.)\s*", re.I)
NAME = re.compile(r"^([А-Я][а-я]{0,3}\.\s*)?[А-Я][а-я]+(-[А-Я][а-я]+)?$")
ROOM = re.compile(r"(?:НУК|NUK)\s*\d+|\d+\s*[а-яa-z]?\s*(?:ТВ|TB|Е|E|М|M|МФ|УПБ)\b|УПБ\s*\d+", re.I)
LATIN = str.maketrans("ABCEHKMOPTXYaceopxy", "АВСЕНКМОРТХУасеорху")
PIN_ROOMS = "--pin-rooms" in sys.argv  # keep each class in the room printed on the sheet
MAX_LOAD_HOURS = 36  # weekly academic hours a named teacher takes on before others (or a placeholder) do
DAYS = {"понеделник": "MONDAY", "вторник": "TUESDAY", "сряда": "WEDNESDAY",
        "четвъртък": "THURSDAY", "петък": "FRIDAY", "събота": "SATURDAY"}


def kind_of(token):
    t = token.lower().replace(" ", "")
    if t.startswith(("л.у", "лу", "уп", "учебна", "уч.")):
        return "LAB_UPRAJNENIQ"
    if t.startswith(("с.у", "су", "к.р")):
        return "SEM_UPRAJNENIQ"
    if t.startswith("к.пр"):
        return "PROEKT"
    if t.startswith("сcп".replace("c", "с")) or t.startswith("ссп"):
        return "SPORT"
    return "LECII"


def room_of(text):
    """Canonical room text the importer understands, such as "608Е" or "НУК317"."""
    if re.search(r"по\s*\d+\s*ПМС", text):
        return ""
    m = ROOM.search(text)
    if not m:
        return ""
    r = m.group(0).translate(LATIN).upper().replace("NUK", "НУК").replace(" ", "")
    r = re.sub(r"^(\d+)[А-Я](?=(ТВ|Е|М|МФ)$)", r"\1", r)  # 417аНУК-style letter suffixes dropped
    return r


def teacher_of(text):
    """'доц. Р. Радков' -> ('Р. Радков', 'доц.'), or None when the text is not a name."""
    t = text.strip()
    titles = " ".join(m.group(0).strip() for m in TITLE.finditer(t))
    name = TITLE.sub("", t).strip(" ,-.")
    name = re.sub(r"\.(?=\S)", ". ", name)
    name = re.sub(r"\s+", " ", name).strip()
    if not name or ROOM.search(name) or re.search(r"лаборатор|зала|кабинет", name, re.I):
        return None
    if titles or NAME.match(name.replace(" ", "")) or re.match(r"^[А-Я][а-я]*\.\s*[А-Я]", name):
        if re.search(r"\d", name) or len(name) > 40:
            return None
        return name, titles
    return None


def entries(cell):
    """Splits a cell into class entries with their attributes."""
    out = []
    for line in cell["text"].split(" / "):
        line = line.strip()
        starts = PARITY_WEEKS.match(line) or PARITY.match(line) or WEEKS.match(line) or SUBGROUP.match(line) or KIND.match(line)
        if starts or not out:
            out.append({"lines": [line]})
        else:
            out[-1]["lines"].append(line)
    result = []
    for e in out:
        head, rest = e["lines"][0], e["lines"][1:]
        parity, weeks, sub = None, None, None
        while True:
            m = PARITY_WEEKS.match(head)
            if m:
                parity = "odd" if m.group(1).lower().startswith("не") else "even"
                weeks = f"{m.group(2)}-{m.group(3)}"
                head = head[m.end():]
                continue
            m = PARITY.match(head)
            if m:
                parity = "odd" if m.group(1).lower().startswith("не") else "even"
                head = head[m.end():]
                continue
            m = WEEKS.match(head)
            if m:
                weeks = f"{m.group(1)}-{m.group(2)}"
                head = head[m.end():]
                continue
            m = SUBGROUP.match(head)
            if m:
                sub = (m.group(1), m.group(2).lower().translate(str.maketrans("ab", "аб")))
                head = head[m.end():]
                continue
            break
        km = KIND.match(head)
        kind = kind_of(km.group(1)) if km else "LECII"
        body = head[km.end():] if km else head
        parts = [p.strip() for p in re.split(r"\s+[-–]\s+|\s*,\s*(?=\()", body) if p.strip()]
        subject = parts[0] if parts else body.strip()
        subject = re.sub(r"\s*\(\d+\s*-\s*\d+\s*с\.?\).*$", "", subject).strip(" -")
        teacher, room = None, ""
        for p in parts[1:] + rest:
            t = teacher_of(p)
            if t and not teacher:
                teacher = t
            r = room_of(p)
            if r and not room:
                room = r
        if not room:
            room = room_of(body)
        if kind == "SPORT":
            subject = "Спорт"
        elif km and kind == "LAB_UPRAJNENIQ" and km.group(1).upper().startswith(("УП", "УЧ")):
            subject = ("УП " + subject).strip()
        if not subject:
            continue
        result.append({"kind": kind, "subject": subject, "teacher": teacher, "room": room,
                       "parity": parity, "weeks": weeks, "sub": sub})
    return result


def canonical(room):
    """'НУК220' -> '220 НУК', '608Е' -> '608 Е' (the catalog form)."""
    m = re.fullmatch(r"(\d+)([А-Я]+)", room) or re.fullmatch(r"([А-Я]+)(\d+)", room)
    if not m:
        return ""
    number, building = (m.group(1), m.group(2)) if m.group(1).isdigit() else (m.group(2), m.group(1))
    return f"{number} {'М' if building == 'МФ' else building}"


def write_rooms(classes, path):
    seeded = set(re.findall(r"\('([^']+)'", open(
        "timetable-app/src/main/resources/db/migration/V2__room_catalog.sql", encoding="utf-8").read()))
    use = collections.defaultdict(collections.Counter)
    size = collections.Counter()
    slot = collections.defaultdict(set)
    for c in classes:
        room = canonical(c["room"]) if c["room"] else ""
        if not room or c["kind"] in ("SPORT", "PROEKT"):
            continue
        use[room][c["kind"]] += 1
        key = (room, c["day"], c["start"], c["weeks"], c["parity"])
        slot[key].update((c["code"], c["course"], c["language"], label) for label in c["labels"])
        size[room] = max(size[room], 15 * len(slot[key]))
    types = {"LECII": "LECTURE_HALL", "SEM_UPRAJNENIQ": "SEMINAR_ROOM", "LAB_UPRAJNENIQ": "COMPUTER_LAB"}
    lines = [
        "-- Rooms used on the official timetables (umo.tu-varna.bg, winter 2026/2027) that V2 lacks.",
        "-- Generated by tools/umo/build_export.py. Type: how the room is used most; capacity: the",
        "-- largest class seen in it (15 students per subgroup), at least 30. Equipment unknown: assumed.",
        "UPDATE room SET id = '114 М' WHERE id = '114 МФ';",
        "INSERT INTO room (id, room_type, capacity, has_projector, has_pc, department) VALUES",
    ]
    values = []
    for room in sorted(use):
        if room in seeded or room == "114 М":
            continue
        kind = use[room].most_common(1)[0][0]
        values.append(f"    ('{room}', '{types[kind]}', {max(30, size[room])}, TRUE, TRUE, NULL)")
    values.append("    ('Спортна зала', 'SPORTS_HALL', 500, FALSE, FALSE, NULL)")
    lines.append(",\n".join(values) + ";")
    for room in sorted(use):
        if room in seeded or room == "114 М":
            lines.append(f"UPDATE room SET capacity = GREATEST(capacity, {size[room]}) WHERE id = '{room}';")
    open(path, "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")
    print(f"{len(values)} new rooms -> {path}")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    cells_path, specialties_path, out_path = args[:3]
    sheets = json.load(open(cells_path, encoding="utf-8"))
    names = {}
    for line in open(specialties_path, encoding="utf-8").read().splitlines():
        if line and not line.startswith(("#", "name;")):
            name, code = line.split(";")[:2]
            names[code] = name

    classes = []  # one per entry and sheet
    for sheet in sheets:
        if "задочно" in sheet["name"]:
            continue
        code = sheet["name"].replace("B", "В").replace("-АЕО", "")
        language = "ENGLISH" if "АЕО" in sheet["name"] else "BULGARIAN"
        specialty = names.get(code, code)
        for cell in sheet["cells"]:
            day = DAYS.get(cell["day"].strip().lower())
            if not day:
                continue
            for e in entries(cell):
                if e["sub"]:
                    labels = [e["sub"][0] + e["sub"][1]]
                elif cell["subgroup"] in ("а", "б"):
                    labels = [str(sheet["grupa"]) + cell["subgroup"]]
                else:
                    labels = [f"{sheet['grupa']}а", f"{sheet['grupa']}б"]
                classes.append(dict(e, specialty=specialty, code=code, language=language,
                                    course=sheet["kurs"], group=sheet["grupa"], labels=labels,
                                    day=day, start=cell["startHour"], hours=cell["hours"]))

    # A bare surname ("Бойчев") is the teacher with that surname, when there is exactly one.
    full = collections.defaultdict(set)
    for c in classes:
        if c["teacher"] and " " in c["teacher"][0]:
            full[c["teacher"][0].split()[-1]].add(c["teacher"][0])
    for c in classes:
        if c["teacher"] and " " not in c["teacher"][0] and len(full[c["teacher"][0]]) == 1:
            c["teacher"] = (next(iter(full[c["teacher"][0]])), c["teacher"][1])
    # The teachers named on the sheets teach the labs and seminars too: a class without a name goes
    # to the named teacher of the same subject (same specialty and course first, then anywhere).
    by_course = collections.defaultdict(collections.Counter)
    by_subject = collections.defaultdict(collections.Counter)
    for c in classes:
        if c["teacher"]:
            by_course[(c["code"], c["course"], c["subject"])][c["teacher"]] += 1
            by_subject[c["subject"]][c["teacher"]] += 1
    teachers = {}

    # Weekly hours per teacher (a shared class counts once, by its length on the sheet); unnamed
    # classes go to a named teacher only while they stay under MAX_LOAD_HOURS.
    load = collections.Counter()
    counted = set()

    def count(name, c):
        key = (name, union_of.get(id(c)) or id(c))
        if key not in counted:
            counted.add(key)
            load[name] += c["hours"]

    chosen = {}

    def teacher_for(c):
        code = c.get("code_for_teacher", c["code"])
        t = c["teacher"]
        group_key = union_of.get(id(c))
        if not t and group_key in chosen:
            t = chosen[group_key]
        if not t:
            candidates = [n for n, _ in by_course[(code, c["course"], c["subject"])].most_common()]
            candidates += [n for n, _ in by_subject[c["subject"]].most_common() if n not in candidates]
            t = next((n for n in candidates if load[n[0]] + c["hours"] <= MAX_LOAD_HOURS), None)
            if t:
                count(t[0], c)
        if not t:
            t = (f"Преподавател {c['subject']} ({code})", "")
        if group_key is not None:
            chosen[group_key] = t
        name = t[0]
        if name not in teachers:
            tid = hashlib.sha1(name.encode()).hexdigest()[:12]
            teachers[name] = {"teacherId": f"umo-{tid}", "externalId": 0, "teacherName": name,
                              "teacherEmail": "", "teacherType": "REGULAR", "teacherTypeText": t[1],
                              "departmentName": "", "facultyName": "", "rows": [], "sport": []}
        return teachers[name]

    # Classes of the same subject, kind, room, time and weeks on several sheets are one shared class
    # (a lecture stream, or e.g. Bulgarian for foreign students taught to many specialties at once).
    shared = collections.defaultdict(list)
    for c in classes:
        if c["kind"] not in ("SPORT", "PROEKT") and c["room"]:
            key = (c["subject"], c["kind"], c["room"], c["day"], c["start"], c["weeks"], c["parity"], c["language"])
            shared[key].append(c)
    union_of = {}
    for key, members in shared.items():
        if len({(m["code"], m["course"], m["group"]) for m in members}) > 1 or key[1] == "LECII":
            named = next((m["teacher"] for m in members if m["teacher"]), None)
            for m in members:
                m["teacher"] = named or m["teacher"]
                if not named:
                    m["shared_code"] = members[0]["code"]
                union_of[id(m)] = key

    for c in classes:
        if c["teacher"]:
            count(c["teacher"][0], c)

    sport = set()
    unions = {}
    stats = collections.Counter()
    for c in classes:
        if c["kind"] == "SPORT":
            sport.add((c["specialty"], c["course"], str(c["group"]), c["language"]))
            continue
        key = union_of.get(id(c))
        if c.get("shared_code"):
            c = dict(c, code_for_teacher=c["shared_code"])
        t = teacher_for(c)
        weeks = c["weeks"] or "1-15"
        if c["parity"]:
            weeks += " нечетни" if c["parity"] == "odd" else " четни"
        union = 0
        if key is not None:
            union = unions.setdefault((t["teacherName"],) + key, len(unions) + 1)
        for label in c["labels"]:
            stats[c["kind"]] += 1
            t["rows"].append({
                "discipline": {"id": hashlib.sha1(c["subject"].encode()).hexdigest()[:12], "name": c["subject"]},
                "kurs": {"text": "", "name": "", "int": c["course"]},
                "specialnost": {"id": c["code"], "name": c["specialty"]},
                "activity": {"text": c["kind"], "name": c["kind"]},
                "group": label,
                # Not pinned: the planner may use any free room of the right kind and size.
                "room": c["room"] if PIN_ROOMS else "",
                "multimediaPC": "не",
                "multimediaLaptop": "не",
                "unionNumber": union,
                "weeks": weeks,
                "semester": {"text": "", "code": 1},
                "studyForm": {"code": 1, "text": "Редовно"},
                "_language": c["language"],
                "_official": {"day": c["day"], "startHour": c["start"], "hours": c["hours"], "room": c["room"]},
            })

    export = {"teachers": [], "sportClasses": [
        {"specialty": s, "course": k, "group": g, "language": lang} for s, k, g, lang in sorted(sport)]}
    for t in sorted(teachers.values(), key=lambda t: t["teacherName"]):
        cards = []
        for language in ("BULGARIAN", "ENGLISH"):
            rows = [r for r in t["rows"] if r.get("_language") == language]
            if not rows:
                continue
            # Union numbers are per perfokarta: renumber.
            renumber = {}
            for r in rows:
                if r["unionNumber"]:
                    r["unionNumber"] = renumber.setdefault(r["unionNumber"], len(renumber) + 1)
                del r["_language"]
            cards.append({"id": f"{t['teacherId']}-{language[:2].lower()}", "signed": False,
                          "oks": "BACHELOR", "semesterType": "ZIMEN",
                          "studyForm": {"code": 1, "text": "Редовно"}, "language": language,
                          "personalRequests": "", "creationDate": "2026-12-13T00:00:00",
                          "rows": rows, "additionalMemberships": [], "iaudActivities": []})
        export["teachers"].append({k: v for k, v in t.items() if k not in ("rows", "sport")}
                                  | {"years": [{"year": 2026, "perfokartas": cards}]})
    json.dump(export, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if len(args) > 3:
        write_rooms(classes, args[3])
    made_up = sum(1 for n in teachers if n.startswith("Преподавател "))
    print(f"{len(export['teachers'])} teachers ({made_up} placeholders for subjects nobody is named for), "
          f"{sum(stats.values())} rows {dict(stats)}, {len(sport)} sport groups, {len(unions)} lecture streams")


if __name__ == "__main__":
    main()
