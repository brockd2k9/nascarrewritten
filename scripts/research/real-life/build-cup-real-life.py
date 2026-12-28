"""
Real-life reference figures for the Cup Series, 1949-1992, as an import file
for Admin -> Real-Life Reference Data (docs/canon/real-life/real-life-cup-1949-1992.csv).

Each season row is one driver's real season from the DriverAverages.com
season standings (https://www.driveraverages.com/nascar/year.php?yr_id=YEAR):
final position, points, starts, wins, top fives, top tens, poles and laps led,
as the source gives them. A champion (position 1) has championships = 1.
Each driver also gets a career row: the season rows added up (1949-1992 only;
a career that went on after 1992 is not complete there, and the row says so).
DNFs are not in the standings and stay blank.

Nothing here is canon or enters the archive's results: approved lines are
shown only beside the archive's figures on /compare/real-life.

  python3 -I scripts/research/real-life/build-cup-real-life.py [cache-dir]

Pages are cached in cache-dir (default: a temporary folder) and parsed as
text; nothing in them is executed.
"""
import csv
import html
import os
import pathlib
import re
import sys
import tempfile
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / "docs" / "canon" / "real-life" / "real-life-cup-1949-1992.csv"
YEARS = range(1949, 1993)
RETRIEVED = "2026-12-27"
COLUMNS = ["driver", "series", "year", "starts", "wins", "poles", "top5", "top10", "laps_led", "championships", "final_position", "points",
           "source_title", "source_url", "confidence", "last_verified", "notes"]


def clean(s):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s))).strip()


def get(url, cache):
    path = os.path.join(cache, re.sub(r"\W", "_", url.split("//")[1]))
    if not os.path.exists(path) or os.path.getsize(path) < 20000:
        for attempt in range(5):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "research-client"})
                open(path, "wb").write(urllib.request.urlopen(req, timeout=60).read())
                if os.path.getsize(path) >= 20000:
                    break
            except Exception:
                pass
            time.sleep(2 * (attempt + 1))
        time.sleep(0.3)
    return open(path, encoding="utf-8", errors="replace").read()


def num(s):
    s = s.replace(",", "").strip()
    return int(s) if re.fullmatch(r"-?\d+", s) else None


def standings(year, cache):
    url = f"https://www.driveraverages.com/nascar/year.php?yr_id={year}"
    t = get(url, cache)
    start = t.find("Standings</")
    table = t[t.find("<th>Pos</th>", start) if "<th>Pos</th>" in t else start:]
    table = table[: table.find("</tbody>")]
    head = [clean(x) for x in re.findall(r"<th[^>]*>(.*?)</th>", table[: table.find("</thead>")], flags=re.S)]
    if head[:2] != ["Pos", "Driver"]:
        raise SystemExit(f"{year}: unexpected standings table {head}")
    col = {h.replace("'s", "").replace(" ", "").lower(): i for i, h in enumerate(head)}
    rows = []
    for tr in re.findall(r"<tr class=\"bgr.*?</tr>", table, flags=re.S):
        c = [clean(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S)]
        if len(c) < len(head) - 1 or not c[1]:
            continue
        g = lambda k: num(c[col[k]]) if k in col and col[k] < len(c) else None
        rows.append({"pos": g("pos"), "driver": c[col["driver"]], "points": g("points"), "starts": g("starts"), "wins": g("wins"), "top5": g("top5"), "top10": g("top10"), "poles": g("poles"), "led": g("lapsled")})
    return url, rows


def main():
    cache = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
    out, career = [], {}
    for year in YEARS:
        url, rows = standings(year, cache)
        names = [r["driver"] for r in rows]
        if len(set(names)) != len(names):
            raise SystemExit(f"{year}: a driver is listed twice")
        for r in rows:
            out.append({
                "driver": r["driver"], "series": "cup", "year": year,
                "starts": r["starts"], "wins": r["wins"], "poles": r["poles"], "top5": r["top5"], "top10": r["top10"], "laps_led": r["led"],
                "championships": 1 if r["pos"] == 1 else 0, "final_position": r["pos"], "points": r["points"],
                "source_title": f"DriverAverages.com, {year} NASCAR Cup Series standings", "source_url": url,
                "confidence": "SINGLE_SOURCE", "last_verified": RETRIEVED,
                "notes": f"The real {year} season as the source's standings give it. Points are the real system's, not the archive's. DNFs are not in the standings.",
            })
            c = career.setdefault(r["driver"], {"seasons": [], "starts": 0, "wins": 0, "poles": 0, "top5": 0, "top10": 0, "laps_led": 0, "championships": 0, "gaps": set()})
            c["seasons"].append(year)
            for k, v in (("starts", r["starts"]), ("wins", r["wins"]), ("poles", r["poles"]), ("top5", r["top5"]), ("top10", r["top10"]), ("laps_led", r["led"])):
                if v is None:
                    c["gaps"].add(k)
                else:
                    c[k] += v
            c["championships"] += 1 if r["pos"] == 1 else 0
        print(year, len(rows), "drivers;", rows[0]["driver"], "champion" if rows and rows[0]["pos"] == 1 else "")
    for driver, c in career.items():
        first, last = min(c["seasons"]), max(c["seasons"])
        row = {"driver": driver, "series": "cup", "year": "", "championships": c["championships"],
               "source_title": "DriverAverages.com, NASCAR Cup Series standings 1949-1992 (season rows added up)",
               "source_url": "https://www.driveraverages.com/nascar/", "confidence": "SINGLE_SOURCE", "last_verified": RETRIEVED,
               "notes": f"The real seasons {first}-{last} on file, added up." + (" Only through 1992: any later real seasons are not included." if last == 1992 else "") + " DNFs are not in the standings."}
        for k in ("starts", "wins", "poles", "top5", "top10", "laps_led"):
            row[k] = "" if k in c["gaps"] else c[k]
        out.append(row)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="") as f:
        w = csv.DictWriter(f, COLUMNS)
        w.writeheader()
        for r in out:
            w.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in COLUMNS})
    print(len(out), "rows ->", OUT.relative_to(ROOT), f"({len(career)} careers)")


if __name__ == "__main__":
    main()
