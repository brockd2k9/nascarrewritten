#!/usr/bin/env python3
"""
Builds the 1949 archive import bundle from the APPROVED 1949 package
(docs/canon/1949: README, results, decisions Q1–Q7, approved Dec 20, 2026).

    python3 scripts/canon-1949-bundle.py > docs/canon/1949/data/archive-bundle-1949.json

Only documented values are written. Unknown stays blank (null). Every entry
carries its sources in `notes`; database values are labelled "secondary".
Death dates and other post-1949 facts are not entered (decision C-2).
The bundle is entered by scripts/canon-1949-enter.ts.
"""
import json
import re
import sys

BASE = "docs/canon/1949/"
R = json.load(open(BASE + "data/results-researched.json"))
P = json.load(open(BASE + "data/points-rewritten.json"))
INP = P["inputs"]

ORDER = ["CLT", "DAB", "OCC", "LAN", "HAM", "MAR", "HEI", "NWS"]
POINTS = "NASCAR Rewritten Points"

SRC_LABEL = {
    "W-standings": "Wikipedia season standings",
    "W-top10": "Wikipedia season top-ten table",
    "W-teams-table": "Wikipedia teams table",
    "W-narrative": "Wikipedia narrative",
    "W-race-article": "Wikipedia race article",
    "DA": "DriverAverages race table (secondary database)",
    "BLOG": "race-history blog",
    "ENC": "Stock Car Racing Encyclopedia (1997)",
    "RR-breakdown": "Racing-Reference lap breakdown via search summary (secondary database)",
}

# ── schedule (README §1, §6; approved) ──
TRACKS = {
    "CLT": dict(name="Charlotte Speedway", city="Charlotte", state="NC", layout=("¾-mile dirt oval", 0.75, "DIRT", "OVAL")),
    "DAB": dict(name="Daytona Beach and Road Course", city="Daytona Beach", state="FL", layout=("Beach and road course (4.15 mi)", 4.15, "SAND", "BEACH_ROAD_COURSE"),
                notes="Course length 4.15 mi in 1949 (Encyclopedia; approved Q4). 4.2 mi is also given by other sources."),
    "OCC": dict(name="Occoneechee Speedway", city="Hillsborough", state="NC", layout=("Dirt oval", None, "DIRT", "OVAL"),
                notes="Length conflicting: 1.0 mi (Encyclopedia) or 0.9 mi. Opening date conflicting: May 5 or September 1947."),
    "LAN": dict(name="Langhorne Speedway", city="Middletown Township", state="PA", opened=1926, layout=("1-mile dirt circle", 1.0, "DIRT", "OTHER"),
                notes="Near Langhorne."),
    "HAM": dict(name="Hamburg Speedway", city="Hamburg", state="NY", layout=("½-mile dirt oval", 0.5, "DIRT", "OVAL"),
                notes="At the Erie County Fairgrounds. Racing from 1946 (1942 also stated)."),
    "MAR": dict(name="Martinsville Speedway", city="Ridgeway", state="VA", opened=1947, layout=("½-mile dirt", 0.5, "DIRT", "UNKNOWN"),
                notes="Near Martinsville. Paved in 1955 (later history, reference only)."),
    "HEI": dict(name="Heidelberg Raceway", city="Scott Township", state="PA", layout=("½-mile dirt", 0.5, "DIRT", "UNKNOWN"),
                notes="Near Pittsburgh. First races May 1948."),
    "NWS": dict(name="North Wilkesboro Speedway", city="North Wilkesboro", state="NC", opened=1947, layout=("½-mile dirt", 0.5, "DIRT", "UNKNOWN")),
}
RACES = {
    "CLT": dict(round=1, date="1949-06-19", name=None, laps=200, miles=150, purseWin=2000,
                notes="Glenn Dunaway finished first and was disqualified (spread rear springs); Jim Roper declared the winner (decision D2). Attendance conflicting: about 13,000 or 18,000."),
    "DAB": dict(round=2, date="1949-07-10", name=None, laps=40, miles=166,
                notes="40 laps of the 4.15-mile beach and road course (166 mi; approved Q4). 164 mi is also given."),
    "OCC": dict(round=3, date="1949-08-07", name=None, laps=200, miles=None,
                notes="200 laps. Distance conflicting: 200 mi (1.0-mile track) or 180 mi (0.9-mile track). No qualifying pole is recorded (decision Q5): Bob Flock started 1st, which is a grid position only."),
    "LAN": dict(round=4, date="1949-09-11", name=None, laps=200, miles=200,
                notes="Lap leaders incomplete: Bob Flock and Curtis Turner are documented; the most-laps leader is not established (decision Q2). Conflicts: most laps (Turner vs Sosebee) and whether Red Byron led laps 1–15."),
    "HAM": dict(round=5, date="1949-09-18", name=None, laps=200, miles=100,
                notes="No qualifying pole is recorded (decision Q5): Glenn Dunaway started 1st, which is a grid position only. Dunaway lost a wheel while leading on lap 134."),
    "MAR": dict(round=6, date="1949-09-25", name=None, laps=200, miles=100,
                notes="100 mi as a half-mile track; 105 mi is also given."),
    "HEI": dict(round=7, date="1949-10-02", name=None, laps=200, miles=100,
                notes="Lap leaders incomplete (decision Q3): Lee Petty led 196 laps; who led the other 4 is disputed (Al Bonnell 4 per DriverAverages, 0 per the Encyclopedia), so Bonnell is not credited."),
    "NWS": dict(round=8, date="1949-10-16", name="Wilkes 200", laps=200, miles=100, notes=None),
}
POLE_SPEED = {"CLT": 67.958, "LAN": 77.482, "HEI": 61.475}
# Approved lap-leader records (scoring-audit.md §1). Counts as documented.
LEADERS = {
    "CLT": [("Bob Flock", 5, 1, 5), ("Bill Blair", 145, 6, 150), ("Jim Roper", 47, 151, 197), ("Glenn Dunaway", None, None, None)],
    "DAB": [("Gober Sosebee", 34, None, None), ("Red Byron", 6, None, None)],
    "OCC": [("Bob Flock", 200, 1, 200)],
    "LAN": [("Bob Flock", None, None, None), ("Curtis Turner", None, None, None)],
    "HAM": [("Glenn Dunaway", 134, 1, 134), ("Jack White", 66, 135, 200)],
    "MAR": [("Curtis Turner", 18, None, None), ("Fonty Flock", 85, None, None), ("Red Byron", 97, None, None)],
    "HEI": [("Lee Petty", 196, None, None)],
    "NWS": [("Bill Blair", 180, None, None), ("Bob Flock", 20, None, None)],
}
MOST = {"CLT": "Bill Blair", "DAB": "Gober Sosebee", "OCC": "Bob Flock", "LAN": None, "HAM": "Glenn Dunaway", "MAR": "Red Byron", "HEI": "Lee Petty", "NWS": "Bill Blair"}
COMPLETE = {k: v[1] for k, v in INP["lapLeaders"].items()}


def owner_team(o):
    """Teams are named after their owners (D4); trade names go in the notes."""
    if not o:
        return None, None
    o = re.sub(r"\s+", " ", o).strip()
    m = re.match(r"^(.*?)\s*\(([^)]+)\)$", o)
    if m:
        return m.group(2).strip(), m.group(1).strip()
    return o, None


def status_of(s):
    if not s:
        return None, None
    t = s.strip().lower()
    if t == "running":
        return "FINISHED", None
    if t == "disqualified":
        return "DISQUALIFIED", "Spread rear springs (post-race inspection)"
    return "DNF", s.strip()


def src_note(x):
    src = x.get("src") or {}
    parts = []
    for field, s in src.items():
        labels = [SRC_LABEL.get(p.strip(), p.strip()) for p in str(s).split(",") if p.strip()]
        if labels:
            parts.append(f"{field}: {'; '.join(labels)}")
    return "Sources — " + " | ".join(parts) if parts else None


def split_make(v):
    """"'49 Oldsmobile" → ("Oldsmobile", "'49 Oldsmobile"): the make, and the car as written."""
    if not v:
        return None, None
    m = re.match(r"^'(\d\d)\s+(.+)$", v.strip())
    return (m.group(2), v.strip()) if m else (v.strip(), None)


def num(v):
    if v in (None, "", "None"):
        return None
    try:
        return int(str(v).strip())
    except ValueError:
        return None


# ── people (drivers.md, approved registry) ──
people = {}
reg = open(BASE + "drivers.md").read().splitlines()
for line in reg:
    if not re.match(r"^\| \d+ \|", line):
        continue
    c = [x.strip() for x in line.strip().strip("|").split("|")]
    name, full, nick, born, _died, bplace, home = c[1], c[2], c[3], c[4], c[5], c[6], c[7]
    blank = lambda v: None if v in ("", "—", "-", "?") else v
    notes = []
    if blank(full) and full != name:
        notes.append(f"Full name: {full} (Wikipedia).")
    hometown = None
    if blank(home):
        m = re.match(r"^(.*?)\s*\(([^)]*)\)\s*$", home)
        hometown = (m.group(1) if m else home).strip()
        notes.append(f"Home in 1949: {home}.")
    people[name] = dict(name=name, nickname=blank(nick), birth=blank(born), birthPlace=blank(bplace), hometown=hometown,
                        roles=["DRIVER"], canonStatus="HISTORICAL", aliases=[], notes=" ".join(notes) or None)
# Approved additions (README §2, Q4/Q6).
for n, y in (("Joe Littlejohn", "1908"), ("Al Bonnell", "1909")):
    if n in people and not people[n]["birth"]:
        people[n]["birth"] = y
        people[n]["notes"] = ((people[n]["notes"] or "") + f" Born {y} (Stock Car Racing Encyclopedia).").strip()
if "Jack White" in people and not people["Jack White"]["hometown"]:
    people["Jack White"]["hometown"] = "Lockport, N.Y."
# The registry lists her as "Ethel Mobley"; the results print "Ethel Flock Mobley".
# One person, named as in the results, with the registry spelling as an alias.
if "Ethel Mobley" in people:
    p = people.pop("Ethel Mobley")
    p["name"] = "Ethel Flock Mobley"
    people["Ethel Flock Mobley"] = p
ALIASES = {"Gober Sosebee": ["Goble Sosebee"], "Mike Eagan": ["Mike Eagen"], "Charles Muscatell": ["Charles Muscatel"], "Ethel Flock Mobley": ["Ethel Mobley"]}
for n, a in ALIASES.items():
    if n in people:
        people[n]["aliases"] = a

# Names whose first part is two words or two initials: give the parts so the
# name prints exactly as in the results (the parser would hide the second part).
NAME_PARTS = {
    "B. E. Renfro": ("B. E.", "Renfro"), "Pee Wee Martin": ("Pee Wee", "Martin"), "R. B. McIntosh": ("R. B.", "McIntosh"),
    "H. F. Stikeleather": ("H. F.", "Stikeleather"), "J. D. Edwards": ("J. D.", "Edwards"), "Ethel Flock Mobley": ("Ethel Flock", "Mobley"),
}


def apply_name_parts():
    for n, (first, last) in NAME_PARTS.items():
        if n in people:
            people[n]["firstName"], people[n]["lastName"] = first, last


# ── teams (owners), makes ──
teams = {}
makes = {}
for code in ORDER:
    for x in R[code]:
        t, trade = owner_team(x.get("owner"))
        if t:
            d = teams.setdefault(t, dict(name=t, canonStatus="HISTORICAL", trade=set()))
            if trade:
                d["trade"].add(trade)
        mk, _ = split_make(x.get("make"))
        if mk:
            makes.setdefault(mk, dict(name=mk, models=[]))
NOT_PEOPLE = {"Petty Enterprises", "Davis Brothers", "Bishop Brothers", "LaBelle Motors", "Grady Cole / Bruce Griffin", "Glimer Goode"}
team_rows = []
for t, d in sorted(teams.items()):
    notes = []
    if d["trade"]:
        notes.append("Also entered as: " + ", ".join(sorted(d["trade"])) + ".")
    if t == "Glimer Goode":
        notes.append('Spelled "Glimer" in the race article and "Gilmer" on the season page; the database credits this car to Petty Enterprises (open conflict).')
    if t == "Grady Cole / Bruce Griffin":
        notes.append("Two owners named by Wikipedia; the database names Grady Cole alone (open conflict).")
    if t == "Petty Enterprises":
        notes.append("Founded 1949 (first called Lee Petty Engineering).")
    row = dict(name=t, canonStatus="HISTORICAL", notes=" ".join(notes) or None)
    if t not in NOT_PEOPLE:
        row["owner"] = t
        people.setdefault(t, dict(name=t, roles=[], canonStatus="HISTORICAL", aliases=[], notes=None))
        if "OWNER" not in people[t]["roles"]:
            people[t]["roles"].append("OWNER")
    if t == "Petty Enterprises":
        row["foundedYear"] = 1949
    team_rows.append(row)

apply_name_parts()

# ── races ──
races = []
for code in ORDER:
    m = RACES[code]
    leaders = {n for n, *_ in LEADERS[code]}
    entries = []
    for x in sorted(R[code], key=lambda y: y["pos"]):
        team, _ = owner_team(x.get("owner"))
        st, reason = status_of(x.get("status"))
        if code == "CLT" and x["driver"] == "Glenn Dunaway":
            st, reason = "DISQUALIFIED", "Spread rear springs (post-race inspection)"
        mk, car = split_make(x.get("make"))
        car = x.get("model") or car
        prize = x.get("prize") if x.get("prize") is not None else x.get("money")
        e = dict(finish=x["pos"], start=num(x.get("grid")), driver=x["driver"], carNumber=x.get("num") or None,
                 team=team, make=mk, laps=num(x.get("laps")), status=st, reason=reason,
                 prizeMoney=prize, canonStatus="HISTORICAL", notes=src_note(x))
        if car:
            e["notes"] = f"Car: {car}. " + (e["notes"] or "")
        if INP["pole"][code] == x["driver"]:
            e["qualifyingPosition"] = 1
            if code in POLE_SPEED:
                e["qualifyingSpeedMph"] = POLE_SPEED[code]
        entries.append(e)
    lap_leaders = []
    for n, laps, fr, to in LEADERS[code]:
        row = dict(driver=n, mostLaps=(MOST[code] == n) or None)
        if fr is not None:
            row.update(fromLap=fr, toLap=to)
        elif laps is not None:
            row["lapsLed"] = laps
        lap_leaders.append(row)
    complete = COMPLETE[code]
    win = sorted(R[code], key=lambda y: y["pos"])[0]
    # Only the Wilkes 200 has a documented event name. The others are named
    # after their track, as the sources identify them; no name is invented.
    rname = m["name"] or TRACKS[code]["name"]
    rnotes = m["notes"]
    if not m["name"]:
        rnotes = "No event name is documented; the race is identified by its track." + (" " + rnotes if rnotes else "")
    races.append(dict(
        season=1949, round=m["round"], sequence=m["round"], ref=str(m["round"]), name=rname, date=m["date"],
        track=TRACKS[code]["name"], layout=TRACKS[code]["layout"][0], type="POINTS", status="COMPLETED",
        countsForPoints=True, countsForWins=True, countsForStats=True,
        scheduledLaps=m["laps"], actualLaps=m["laps"], scheduledDistanceMiles=m["miles"], actualDistanceMiles=m["miles"],
        pole=INP["pole"][code], poleMethod="QUALIFYING" if INP["pole"][code] else None,
        lapLeadersComplete=complete, canonStatus="HISTORICAL", notes=rnotes,
        entries=entries, lapLeaders=lap_leaders,
        dataStatus=dict(RESULTS="PROVISIONAL", LAPS_LED="PROVISIONAL" if complete else "INCOMPLETE",
                        QUALIFYING="INCOMPLETE", PRIZE_MONEY="PROVISIONAL" if code in ("DAB", "NWS") else "INCOMPLETE"),
    ))

tracks = []
for code in ORDER:
    t = TRACKS[code]
    ln, length, surf, shape = t["layout"]
    tracks.append(dict(name=t["name"], city=t["city"], state=t["state"], country="USA", openedYear=t.get("opened"),
                       canonStatus="HISTORICAL", notes=t.get("notes"),
                       layouts=[dict(name=ln, lengthMiles=length, surface=surf, shape=shape)]))

# Approved final standings (points-rewritten.json), checked by the import against the engine.
standings = []
for d in P["drivers"]:
    standings.append(dict(season=1949, championship="DRIVER", position=d["pos"], driver=d["who"], points=d["pts"], wins=d["wins"]))
for o in P["owners"]:
    t, n = o["who"].rsplit("#", 1)
    standings.append(dict(season=1949, championship="OWNER", position=o["pos"], team=t, carNumber=n, points=o["pts"], wins=o["wins"]))

bundle = dict(
    format="nascar-rewritten-import", version=1,
    seasons=[dict(year=1949, status="COMPLETE", driverPointsSystem=POINTS, ownerPointsSystem=POINTS, scheduledRaceCount=8,
                  canonStatus="ALTERED",
                  notes="Strictly Stock season. Results are historical; the championship is scored under the NASCAR Rewritten points system (decision D1). Canon approved Dec 20, 2026. Sources are secondary (see docs/canon/1949).")],
    people=sorted(people.values(), key=lambda p: p["name"]),
    teams=team_rows,
    tracks=tracks,
    manufacturers=sorted(makes.values(), key=lambda m: m["name"]),
    races=races,
    standings=standings,
    divergenceNotes=[dict(
        title="1949 is scored under the NASCAR Rewritten points system", year=1949, entityType="Season", entity="1949",
        realWorldOutcome="1949 was scored on a purse-based points system (Red Byron champion, 842.5 points).",
        alternateOutcome="Scored 100-90…10 for the top ten, +5 qualifying pole, +1 led a lap, +1 most laps led (S1–S10). Red Byron champion (368); Raymond Parks #22 owners' champion (368).",
        rationale="Decision D1, approved by the administrator on December 19, 2026.",
        consequences="Every 1949 position below 5th differs from real history. Later seasons are decided when planned; nothing follows automatically.",
        status="ALTERED")],
)
json.dump(bundle, sys.stdout, indent=1, ensure_ascii=False)
print()
