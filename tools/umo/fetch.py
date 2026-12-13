"""Downloads the official weekly timetables (winter semester) from umo.tu-varna.bg.

The site is one form: POST spec (specialty id), kurs (1-5) and grupa (1-10) to
index.php?option=com_razp_zimen_sem&Itemid=28. The answer is an Excel-exported HTML table, or
the bare form when that group has no timetable.

Usage: python -I tools/umo/fetch.py [out_dir] [semester]
  out_dir   default data/umo/zimen
  semester  zimen (winter, default) or leten (summer; empty until the university publishes it)
"""
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

SEMESTER = sys.argv[2] if len(sys.argv) > 2 else "zimen"
BASE = f"http://umo.tu-varna.bg/index.php?option=com_razp_{SEMESTER}_sem"
FORM = BASE
QUERY = BASE + "&Itemid=28"
HEADERS = {"User-Agent": "timetable-pilot-fetch/0.1"}
DELAY = 3
RETRY_WAITS = (30, 120, 300)


def get(url, data=None):
    body = urllib.parse.urlencode(data).encode() if data else None
    for wait in RETRY_WAITS + (None,):
        req = urllib.request.Request(url, data=body, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except OSError as error:
            if wait is None:
                raise
            print(f"  retry in {wait}s: {error}", flush=True)
            time.sleep(wait)


def specialties(page):
    select = re.search(r"<select name=spec>(.*?)</select>", page, re.S).group(1)
    return [(v, html.unescape(n).strip()) for v, n in re.findall(r"value='(\d+)'[^>]*>([^<]*)", select)]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "data/umo/zimen")
    out.mkdir(parents=True, exist_ok=True)
    specs = specialties(get(FORM))
    index = []
    for spec_id, name in specs:
        for kurs in range(1, 6):
            for grupa in range(1, 11):
                target = out / f"{spec_id}_{kurs}_{grupa}.html"
                if target.exists():
                    page = target.read_text(encoding="utf-8")
                else:
                    page = get(QUERY, {"spec": spec_id, "kurs": kurs, "grupa": grupa})
                    time.sleep(DELAY)
                    if "РАЗПИС НА УЧЕБНИТЕ" not in page:
                        break
                    target.write_text(page, encoding="utf-8")
                index.append({"spec": spec_id, "name": name, "kurs": kurs, "grupa": grupa, "file": target.name})
                print(name, kurs, grupa, flush=True)
    (out / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(index)} timetables")


if __name__ == "__main__":
    main()
