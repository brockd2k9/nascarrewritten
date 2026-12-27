"""
The real 1992 Cup schedule and lineups (docs/canon/schedules/1992.json), in
the same form as 1949-1991, from real-1992-driveraverages.json.

  python3 scripts/research/expansion-1987-1991/build-cup-1992.py

- Track names are the register's (docs/canon/schedules/tracks.json), and the
  layout, scheduled laps and distance are those of the same race (same track,
  same place in the season) in 1991: the 1992 source gives the laps run, which
  a shortened race (the rain-shortened Southern 500, the Glen) cuts short.
- Purses are not in the source: each race takes the 1991 estimate for the same
  race and says so (purseSource ESTIMATED).
- Exhibitions as in 1991: the Busch Clash, the two Daytona 125s and The
  Winston (the Winston Open, a separate qualifier, is left out as in 1991).
- Entries: every car that started, [driver, team, number, make], ordered by
  car number, with the source's names (the names every earlier season uses).
"""
import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SRC = os.path.join(ROOT, "docs", "canon", "expansion-1987-1991", "real-1992-driveraverages.json")
PREV = os.path.join(ROOT, "docs", "canon", "schedules", "1991.json")
OUT = os.path.join(ROOT, "docs", "canon", "schedules", "1992.json")
MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}
TRACK = {
    "Rockingham Speedway": "North Carolina Motor Speedway",
    "Richmond Raceway": "Richmond International Raceway",
    "EchoPark Speedway": "Atlanta Motor Speedway",
    "Bristol Motor Speedway": "Bristol International Raceway",
    "Dover International Speedway": "Dover Downs International Speedway",
    "Sonoma Raceway": "Sears Point International Raceway",
    "Pocono Raceway": "Pocono International Raceway",
    "Phoenix Raceway": "Phoenix International Raceway",
}
EXHIBITION_NAME = {
    "Busch Clash": "Busch Clash",
    "Gatorade Twin 125 Qualifier (Race 1)": "Daytona Twin 125 No. 1",
    "Gatorade Twin 125 Qualifier (Race 2)": "Daytona Twin 125 No. 2",
    "The Winston": "The Winston",
}


def iso(s):
    m, d, y = s.replace(",", "").split()
    return f"{y}-{MONTHS[m]:02d}-{int(d):02d}"


def number_key(n):
    return (0, int(n), len(n), n) if n.isdigit() else (1, 0, len(n), n)


def main():
    src = json.load(open(SRC))
    prev = json.load(open(PREV))["races"]
    races = []
    seen = {}
    for r in src["exhibitions"] + src["cup"]:
        exhibition = r["round"] is None
        if exhibition and r["name"] not in EXHIBITION_NAME:
            continue
        name = EXHIBITION_NAME.get(r["name"], r["name"])
        track = TRACK.get(r["track"], r["track"])
        k = (track, bool(exhibition), name if exhibition else None)
        nth = seen.get(k, 0)
        seen[k] = nth + 1
        same = [p for p in prev if p["track"] == track and bool(p.get("exhibition")) == exhibition and (not exhibition or p["name"] == name)]
        assert len(same) > nth, (r["name"], track)
        p = same[nth]
        entries = sorted(([e["driver"], e["team"], e["number"], e["make"]] for e in r["results"]), key=lambda e: number_key(e[2]))
        race = {
            "name": name,
            "date": iso(r["date"]),
            "track": track,
            "layout": p["layout"],
            "laps": p["laps"],
            "miles": p["miles"],
            "purse": p["purse"],
            "purseSource": "ESTIMATED",
        }
        if exhibition:
            race["exhibition"] = True
        race["entries"] = entries
        races.append(race)
    races.sort(key=lambda r: (r["date"], not r.get("exhibition", False)))
    assert sum(not r.get("exhibition") for r in races) == 29
    # One race per line, as in the earlier seasons' files.
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in races)
    open(OUT, "w").write('{"year":1992,"races":[\n' + body + "\n]}\n")
    print(len(races), "races,", sum(len(r["entries"]) for r in races), "entries")


if __name__ == "__main__":
    main()
