"""
Real-life reference figures for the 1987-1992 Grand National seasons, as
import files (1987-1991 and 1992) for Admin -> Real-Life Reference Data (preview, then approval).

Each row is one driver's real season in NASCAR's second series, totalled from
the race results in real-gn-results.json (DriverAverages.com). Nothing here is
canon or enters the archive's results: approved lines are shown only beside
the archive's figures on /compare/real-life.

  starts    races in the source's results
  wins      finished first
  poles     started first (the source's starting position)
  top5/10   finished in the top five / ten
  laps_led  laps led
  dnf       not running at the finish
Championship, points finish and points are left blank: the race results do not
give them. Team is the season's most frequent named team; blank when the source
names none.

Run: python3 -I scripts/research/expansion-1987-1991/build-gn-real-life.py
"""
import collections, csv, json, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[3]
DIR = ROOT / "docs/canon/expansion-1987-1991"
data = json.loads((DIR / "real-gn-results.json").read_text())
retrieved = data["retrieved"]
COLUMNS = ["driver", "series", "year", "starts", "wins", "poles", "top5", "top10", "laps_led", "dnf",
           "team", "car_number", "manufacturer", "source_title", "source_url", "confidence", "last_verified", "notes"]

rows = []
for year, races in sorted(data["seasons"].items()):
    seasons = collections.defaultdict(list)
    for race in races:
        for e in race["results"]:
            seasons[e["driver"]].append(e)
    for driver, es in seasons.items():
        common = lambda k: (collections.Counter(e[k] for e in es if e[k]).most_common(1) or [(None, 0)])[0][0]
        rows.append({
            "driver": driver, "series": "Busch Grand National", "year": year,
            "starts": len(es),
            "wins": sum(e["finish"] == 1 for e in es),
            "poles": sum(e["start"] == 1 for e in es),
            "top5": sum(e["finish"] <= 5 for e in es),
            "top10": sum(e["finish"] <= 10 for e in es),
            "laps_led": sum(e["led"] for e in es),
            "dnf": sum(e["status"] != "running" for e in es),
            "team": common("team") or "", "car_number": common("number") or "", "manufacturer": common("make") or "",
            "source_title": f"DriverAverages.com, {year} NASCAR second-series race results",
            "source_url": f"https://www.driveraverages.com/nascar_secondseries/year.php?yr_id={year}",
            "confidence": "SINGLE_SOURCE", "last_verified": retrieved,
            "notes": f"Totalled from all {len(races)} race results of the real {year} season: poles are starts from first; DNFs are cars not running at the finish. Points and championship not in the source's race results.",
        })
rows.sort(key=lambda r: (r["year"], -r["wins"], -r["top5"], -r["starts"], r["driver"]))
# One import file per batch, so a file already imported never changes: 1992
# was added later and has its own.
for name, years in (("real-life-gn-1987-1991.csv", {"1987", "1988", "1989", "1990", "1991"}), ("real-life-gn-1992.csv", {"1992"})):
    out = DIR / name
    part = [r for r in rows if r["year"] in years]
    with out.open("w", newline="") as f:
        w = csv.DictWriter(f, COLUMNS)
        w.writeheader()
        w.writerows(part)
    print(f"{len(part)} rows -> {out.relative_to(ROOT)}")
for y in sorted(data["seasons"]):
    top = [r for r in rows if r["year"] == y][:3]
    print(y, len([r for r in rows if r["year"] == y]), "drivers;", "; ".join(f"{r['driver']} {r['wins']}W {r['top5']}T5 {r['starts']}S" for r in top))
