"""
Build the 1987-1992 Cup and Grand National schedule proposals.

  python3 scripts/research/expansion-1987-1991/build-schedules.py

Reads (all committed):
  docs/canon/schedules/<year>.json            the real Cup schedules and lineups
  docs/canon/schedules/tracks.json            the verified track register
  docs/canon/expansion-1987-1991/real-busch-grand-national.json
                                              real second-division schedules (research)
Writes:
  docs/canon/expansion-1987-1991/cup-<year>.json
  docs/canon/expansion-1987-1991/gn-<year>.json
  docs/canon/expansion-1987-1991/schedule-report.json

Deterministic: running it twice gives the same files. Nothing here is canon;
the files are proposals that scripts/expansion-1987-1991-enter.ts loads as
unreviewed schedules.
"""
import datetime as dt
import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
CANON = os.path.join(ROOT, "docs", "canon")
OUT = os.path.join(CANON, "expansion-1987-1991")
YEARS = range(1987, 1993)
GN_RACES = 26

tracks = json.load(open(os.path.join(CANON, "schedules", "tracks.json")))["tracks"]
track_by_name = {t["name"]: t for t in tracks}
real_gn = json.load(open(os.path.join(OUT, "real-busch-grand-national.json")))["seasons"]


def d(s):
    return dt.date.fromisoformat(s)


def iso(x):
    return x.isoformat()


def layout_for(track, year, date=None):
    """The register's layout valid in `year` (for Richmond 1988: the 0.542 track before September)."""
    t = track_by_name[track]
    valid = [l for l in t["layouts"] if (l["from"] is None or l["from"] <= year) and (l["to"] is None or l["to"] >= year)]
    if track == "Richmond International Raceway" and year == 1988:
        valid = [l for l in valid if (l["miles"] == 0.75) == (date is not None and date >= dt.date(1988, 9, 1))]
    assert valid, (track, year)
    return valid[-1]


def classify(layout):
    """Track classification (src/lib/track-class.ts): short < 1 mile; intermediate 1 to < 2; superspeedway >= 2; road courses by shape."""
    if layout["shape"] in ("ROAD_COURSE", "STREET_COURSE", "BEACH_ROAD_COURSE"):
        return "ROAD_COURSE"
    m = layout["miles"]
    if m is None:
        return "UNKNOWN"
    if m < 1:
        return "SHORT_TRACK"
    if m < 2:
        return "INTERMEDIATE"
    return "SUPERSPEEDWAY"


# Real second-division track names -> the register's track. Venues not in the
# register are dropped and listed as research tasks (no configuration is invented).
VENUE = {
    "Daytona International Speedway": "Daytona International Speedway",
    "North Carolina Motor Speedway": "North Carolina Motor Speedway",
    "North Carolina Speedway": "North Carolina Motor Speedway",
    "Martinsville Speedway": "Martinsville Speedway",
    "Hickory Motor Speedway": "Hickory Speedway",
    "Hickory Speedway": "Hickory Speedway",
    "Darlington Raceway": "Darlington Raceway",
    "Bristol Motor Speedway": "Bristol International Raceway",
    "Bristol International Speedway": "Bristol International Raceway",
    "Langley Speedway": "Langley Field Speedway",
    "South Boston Speedway": "South Boston Speedway",
    "Charlotte Motor Speedway": "Charlotte Motor Speedway",
    "Dover International Speedway": "Dover Downs International Speedway",
    "Dover Downs International Speedway": "Dover Downs International Speedway",
    "Nashville Speedway USA": "Fairgrounds Speedway",
    "Richmond International Raceway": "Richmond International Raceway",
    "Oxford Plains Speedway": "Oxford Plains Speedway",
    # Register tracks that first appear on the real schedule in 1992.
    "Atlanta Motor Speedway": "Atlanta Motor Speedway",
    "Michigan International Speedway": "Michigan International Speedway",
    "Talladega Superspeedway": "Talladega Superspeedway",
    "Watkins Glen International": "Watkins Glen International",
}
# Standard second-division distances at the big tracks (laps). At short
# tracks the race title's number is its lap count.
LAPS = {
    "Daytona International Speedway": 120,
    "North Carolina Motor Speedway": 197,
    "Darlington Raceway": 147,
    "Charlotte Motor Speedway": 200,
    "Dover Downs International Speedway": 200,
    "Texas World Speedway": 100,
    "Atlanta Motor Speedway": 200,
}
# From 1992 the real race's own distance is known: the laps the winner ran in
# the DriverAverages results (real-gn-results.json), matched by date.
real_results = json.load(open(os.path.join(OUT, "real-gn-results.json")))["seasons"]
MONTHS_ = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}


def real_laps(year, day):
    if year < 1992 or str(year) not in real_results:
        return None
    best = None
    for r in real_results[str(year)]:
        m, dd, yy = r["date"].replace(",", "").split()
        gap = abs((dt.date(int(yy), MONTHS_[m], int(dd)) - day).days)
        if gap <= 3 and (best is None or gap < best[0]):
            best = (gap, max(e["laps"] or 0 for e in r["results"]))
    return best[1] if best else None
SHORT_NAME = {
    "Daytona International Speedway": "Daytona",
    "North Carolina Motor Speedway": "Rockingham",
    "Martinsville Speedway": "Martinsville",
    "Hickory Speedway": "Hickory",
    "Darlington Raceway": "Darlington",
    "Bristol International Raceway": "Bristol",
    "Langley Field Speedway": "Hampton",
    "South Boston Speedway": "South Boston",
    "Charlotte Motor Speedway": "Charlotte",
    "Dover Downs International Speedway": "Dover",
    "Fairgrounds Speedway": "Nashville",
    "Richmond International Raceway": "Richmond",
    "Oxford Plains Speedway": "Oxford",
    "North Wilkesboro Speedway": "North Wilkesboro",
    "Texas World Speedway": "Texas World",
    "Atlanta Motor Speedway": "Atlanta",
}
MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}


def race_name(venue, laps, layout):
    """Neutral name: the lap count at a short track, the distance in miles elsewhere."""
    miles = laps * layout["miles"]
    n = laps if layout["miles"] < 1 else int(round(miles / 50.0) * 50)
    return f"{SHORT_NAME[venue]} {n}"


def saturday_of(x):
    """The Saturday of the race weekend: Saturday stays, Sunday goes back a day, Monday-Friday go to the nearest Saturday."""
    wd = x.weekday()  # Mon=0 .. Sun=6
    if wd == 5:
        return x
    if wd == 6:
        return x - dt.timedelta(days=1)
    return x + dt.timedelta(days=5 - wd) if wd >= 3 else x - dt.timedelta(days=wd + 2)


def last_sunday_of_july(y):
    x = dt.date(y, 7, 31)
    return x - dt.timedelta(days=(x.weekday() - 6) % 7)


report = {"years": {}, "researchTasks": [], "rules": []}
missing_venues = {}

prev_gn = []
for year in YEARS:
    cup = json.load(open(os.path.join(CANON, "schedules", f"{year}.json")))["races"]
    cup = [dict(r) for r in cup]
    # ── Cup: Texas World Speedway on the last Sunday of July ─────────────
    tws_day = last_sunday_of_july(year)
    moved = []
    for r in cup:
        if r["date"] == iso(tws_day):
            # The summer Talladega race moves one week, to the first Sunday of
            # August: an open weekend every year 1987-1991, and the date the
            # race itself ran on through 1982.
            assert r["track"] == "Talladega Superspeedway", (year, r)
            new = tws_day + dt.timedelta(days=7)
            assert all(x["date"] != iso(new) for x in cup), (year, "first Sunday of August is not open")
            moved.append({"race": r["name"], "from": r["date"], "to": iso(new), "why": "Texas World Speedway takes the last Sunday of July; the summer Talladega race moves to the open first Sunday of August, where it ran through 1982."})
            r["date"] = iso(new)
            r["scheduleNote"] = f"Moved from {moved[-1]['from']} to make room for Texas World Speedway (proposal, needs approval)."
    # Cup races run on Sundays. A Saturday race moves to the Sunday after it;
    # a Monday date was a real rain postponement (weather is not carried
    # into this universe), so the race returns to its scheduled Sunday.
    for r in cup:
        if r.get("exhibition"):
            continue
        day = d(r["date"])
        if day.weekday() in (5, 0):
            new = day + dt.timedelta(days=1 if day.weekday() == 5 else -1)
            assert all(x["date"] != iso(new) or x.get("exhibition") for x in cup if x is not r), (year, r["name"])
            why = "Cup races run on Sundays (the administrator's rule): the Saturday race moves to Sunday" if day.weekday() == 5 else "the real Monday date was a rain postponement; the race returns to its scheduled Sunday"
            moved.append({"race": r["name"], "from": r["date"], "to": iso(new), "why": why})
            r["scheduleNote"] = f"{why} ({r['date']} -> {iso(new)}; proposal, needs approval)."
            r["date"] = iso(new)
    pocono = max((r for r in cup if r["track"] == "Pocono International Raceway" and r["date"] < iso(tws_day)), key=lambda r: r["date"])
    michigan = [r for r in cup if r["track"] == "Michigan International Speedway"]
    tws = {
        "name": "Texas 400",
        "date": iso(tws_day),
        "track": "Texas World Speedway",
        "layout": "2-mile paved oval",
        "laps": 200,
        "miles": 400.0,
        "purse": michigan[0]["purse"],
        "purseSource": "ESTIMATED",
        "alternateHistory": True,
        "scheduleNote": "Added in this universe: Texas World Speedway returns to the Cup schedule at the end of July (the administrator's requirement, December 26, 2026). 200 laps / 400 miles, the distance of the last Cup races there (1979-1981). Purse estimated from the same season's Michigan 400.",
        "entriesFrom": f"{pocono['name']} ({pocono['date']})",
        "entries": pocono["entries"],
    }
    cup.append(tws)
    cup.sort(key=lambda r: (r["date"], r.get("exhibition", False) is False))
    json.dump({"year": year, "series": "cup", "races": cup}, open(os.path.join(OUT, f"cup-{year}.json"), "w"), indent=1, ensure_ascii=False)
    cup_points = [r for r in cup if not r.get("exhibition")]

    # ── Grand National ─────────────────────────────────────────────────────
    cup_by_track = {}
    for r in cup_points:
        cup_by_track.setdefault(r["track"], []).append(d(r["date"]))
    src_year = year if real_gn[str(year)]["races"] else 1988
    src = real_gn[str(src_year)]["races"]
    gn = []
    dropped = []
    for r in src:
        m = re.match(r"([A-Za-z]+) (\d+)", r["date"] or "")
        real_date = dt.date(src_year, MONTHS[m.group(1)], int(m.group(2)))
        when = real_date + dt.timedelta(days=364 * (year - src_year))  # same weekday a year earlier
        venue = VENUE.get(r["track"])
        if not venue:
            dropped.append({"race": r["title"], "track": r["track"], "date": iso(real_date)})
            missing_venues.setdefault(r["track"], set()).add(src_year)
            continue
        sat = saturday_of(when)
        # A race at a Cup venue within ten days of the Cup race there joins
        # that Cup weekend (Saturday before the Sunday race).
        near = [c for c in cup_by_track.get(venue, []) if abs((c - sat).days) <= 10 and c.weekday() == 6]
        shared = None
        if near:
            c = min(near, key=lambda c: abs((c - sat).days))
            sat, shared = c - dt.timedelta(days=1), c
        num = re.search(r"(\d{3})", r["title"])
        known = real_laps(year, real_date) if src_year == year else None
        laps = known or LAPS.get(venue) or (int(num.group(1)) if num else 200)
        lay = layout_for(venue, year, sat)
        verified_name = src_year == year
        gn.append({
            "name": r["title"] if verified_name else race_name(venue, laps, lay),
            "date": iso(sat),
            "track": venue,
            "layout": lay["name"],
            "laps": laps,
            "miles": round(laps * lay["miles"], 2),
            "purse": None,
            "purseSource": "UNKNOWN",
            "basis": f"real {src_year} race ({r['title']}, {r['date']})" + ("" if verified_name else f", moved to the matching {year} weekend; the real {year} race is not verified"),
            "distanceBasis": "the real race's laps (DriverAverages)" if known else "standard distance at the track" if venue in LAPS else ("the race title's lap count" if num else "estimated: 200 laps"),
            "sharedWithCup": iso(shared) if shared else None,
            "entries": [],
        })
    # Fill to 26 with shared weekends the series did not have in real life,
    # short tracks first (in order), Texas World always.
    fill = [("Texas World Speedway", tws_day)]
    for tr in ["North Wilkesboro Speedway", "Richmond International Raceway", "Martinsville Speedway", "Bristol International Raceway", "Dover Downs International Speedway", "North Carolina Motor Speedway", "Darlington Raceway", "Atlanta Motor Speedway"]:
        for c in sorted(cup_by_track.get(tr, [])):
            fill.append((tr, c))
    taken = {g["date"] for g in gn}
    per_track = {}
    for g in gn:
        per_track[g["track"]] = per_track.get(g["track"], 0) + 1
    for tr, cday in fill:
        if len(gn) >= GN_RACES and tr != "Texas World Speedway":
            break
        if cday.weekday() != 6:
            continue  # a Saturday-night or midweek Cup race leaves no Saturday
        sat = cday - dt.timedelta(days=1)
        if tr == "Texas World Speedway" and iso(sat) in taken:
            # Texas World always runs: a standalone race on that Saturday
            # moves to the nearest open Saturday.
            other = next(g for g in gn if g["date"] == iso(sat))
            assert not other["sharedWithCup"], (year, other)
            for k in (7, -7, 14, -14, 21, -21):
                alt = iso(sat + dt.timedelta(days=k))
                if alt not in taken:
                    break
            taken.discard(other["date"])
            other["basis"] += f"; moved from {other['date']} to {alt} to make room for Texas World Speedway"
            other["date"] = alt
            taken.add(alt)
        if iso(sat) in taken or per_track.get(tr, 0) >= 3 or any(g["track"] == tr and g["sharedWithCup"] == iso(cday) for g in gn):
            continue
        lay = layout_for(tr, year, sat)
        laps = LAPS.get(tr, 200)
        gn.append({
            "name": race_name(tr, laps, lay),
            "date": iso(sat),
            "track": tr,
            "layout": lay["name"],
            "laps": laps,
            "miles": round(laps * lay["miles"], 2),
            "purse": None,
            "purseSource": "UNKNOWN",
            "basis": "added in this universe: Saturday support race on the Cup weekend" + (" (Texas World Speedway, the administrator's requirement)" if tr == "Texas World Speedway" else ""),
            "distanceBasis": "standard distance at the track" if tr in LAPS else "estimated: 200 laps",
            "sharedWithCup": iso(cday),
            "alternateHistory": True,
            "entries": [],
        })
        taken.add(iso(sat))
        per_track[tr] = per_track.get(tr, 0) + 1
    # Still short: a standalone Saturday at a short track the register
    # verifies, on the first open weekend from April to September that is at
    # least four weeks from that track's other race.
    for tr in ["Fairgrounds Speedway", "Langley Field Speedway", "South Boston Speedway", "Hickory Speedway", "Oxford Plains Speedway"]:
        if len(gn) >= GN_RACES:
            break
        if per_track.get(tr, 0) >= 3:
            continue
        sat = dt.date(year, 4, 1)
        sat += dt.timedelta(days=(5 - sat.weekday()) % 7)
        while sat.month <= 9:
            mine = [d(g["date"]) for g in gn if g["track"] == tr]
            if iso(sat) not in taken and all(abs((sat - m).days) >= 28 for m in mine):
                break
            sat += dt.timedelta(days=7)
        if sat.month > 9:
            continue
        lay = layout_for(tr, year, sat)
        gn.append({
            "name": f"{SHORT_NAME[tr]} 200",
            "date": iso(sat),
            "track": tr,
            "layout": lay["name"],
            "laps": 200,
            "miles": round(200 * lay["miles"], 2),
            "purse": None,
            "purseSource": "UNKNOWN",
            "basis": "added in this universe: standalone short-track date (replaces a real race at a venue the register does not yet verify)",
            "distanceBasis": "estimated: 200 laps",
            "sharedWithCup": None,
            "alternateHistory": True,
            "entries": [],
        })
        taken.add(iso(sat))
        per_track[tr] = per_track.get(tr, 0) + 1
    # Too many: drop standalone repeats at the most-visited track, latest first.
    while len(gn) > GN_RACES:
        counts = {}
        for g in gn:
            counts[g["track"]] = counts.get(g["track"], 0) + 1
        keep = lambda g: g["track"] != "Texas World Speedway"
        cand = [g for g in gn if keep(g) and not g["sharedWithCup"] and counts[g["track"]] > 1] or [g for g in gn if keep(g) and counts[g["track"]] > 1]
        cand.sort(key=lambda g: (-counts[g["track"]], g["date"]), reverse=False)
        victim = max(cand, key=lambda g: (counts[g["track"]], g["date"]))
        gn.remove(victim)
        dropped.append({"race": victim["name"], "track": victim["track"], "date": victim["date"], "why": "trimmed to 26 races (most-visited venue)"})
    # Short tracks must stay a majority. Where the real schedule has moved to
    # bigger tracks (1992: Atlanta, Michigan, Talladega and Watkins Glen were
    # new), drop the big-track races at venues new this season, latest first,
    # and give each date back to a short track: a standalone date at a short
    # track the register verifies, as above. Earlier seasons never need this.
    short = lambda g: classify(layout_for(g["track"], year, d(g["date"]))) == "SHORT_TRACK"
    before = {g["track"] for g in prev_gn}
    while sum(short(g) for g in gn) * 2 <= GN_RACES:
        new_venue = [g for g in gn if not short(g) and not g.get("alternateHistory") and g["track"] not in before]
        assert new_venue, (year, "short tracks are not a majority and no new big-track venue to give back")
        victim = max(new_venue, key=lambda g: g["date"])
        gn.remove(victim)
        taken.discard(victim["date"])
        per_track[victim["track"]] -= 1
        dropped.append({"race": victim["name"], "track": victim["track"], "date": victim["date"], "why": "a big track new to the schedule this season, dropped so that short tracks stay a majority (the administrator's rule)"})
        for tr in sorted(["Fairgrounds Speedway", "Langley Field Speedway", "South Boston Speedway", "Hickory Speedway", "Oxford Plains Speedway"], key=lambda t: per_track.get(t, 0)):
            if per_track.get(tr, 0) >= 3:
                continue
            # The open Saturday (April to September) farthest from any other
            # race, at least four weeks from this track's other dates.
            mine = [d(g["date"]) for g in gn if g["track"] == tr]
            sats = [dt.date(year, 4, 1) + dt.timedelta(days=(5 - dt.date(year, 4, 1).weekday()) % 7 + 7 * k) for k in range(27)]
            open_sats = [x for x in sats if x.month <= 9 and iso(x) not in taken and all(abs((x - m).days) >= 28 for m in mine)]
            if not open_sats:
                continue
            sat = max(open_sats, key=lambda x: (min(abs((x - d(t)).days) for t in taken), -x.toordinal()))
            lay = layout_for(tr, year, sat)
            gn.append({
                "name": f"{SHORT_NAME[tr]} 200",
                "date": iso(sat),
                "track": tr,
                "layout": lay["name"],
                "laps": 200,
                "miles": round(200 * lay["miles"], 2),
                "purse": None,
                "purseSource": "UNKNOWN",
                "basis": f"added in this universe: standalone short-track date in place of the {victim['name']} ({victim['track']}), so that short tracks stay a majority",
                "distanceBasis": "estimated: 200 laps",
                "sharedWithCup": None,
                "alternateHistory": True,
                "entries": [],
            })
            taken.add(iso(sat))
            per_track[tr] = per_track.get(tr, 0) + 1
            break
        else:
            raise AssertionError((year, "no short track has an open date"))
    prev_gn = gn
    gn.sort(key=lambda g: g["date"])
    # One race per Saturday.
    seen = set()
    for g in gn:
        while g["date"] in seen:
            g["date"] = iso(d(g["date"]) + dt.timedelta(days=7))
            g["sharedWithCup"] = None
        seen.add(g["date"])
    gn.sort(key=lambda g: g["date"])
    assert len(gn) == GN_RACES, (year, len(gn))
    assert sum(g["track"] == "Texas World Speedway" for g in gn) == 1, year
    classes = {}
    for g in gn:
        g["trackClass"] = classify(layout_for(g["track"], year, d(g["date"])))
        classes[g["trackClass"]] = classes.get(g["trackClass"], 0) + 1
    assert classes.get("SHORT_TRACK", 0) * 2 > GN_RACES, (year, classes)
    assert all(d(g["date"]).weekday() == 5 for g in gn)
    json.dump({"year": year, "series": "grand-national", "races": gn}, open(os.path.join(OUT, f"gn-{year}.json"), "w"), indent=1, ensure_ascii=False)
    report["years"][str(year)] = {
        "cupPointsRaces": len(cup_points),
        "texasWorld": {"date": iso(tws_day), "laps": 200, "miles": 400.0, "layout": "2-mile paved oval"},
        "cupMoves": moved,
        "gnRaces": len(gn),
        "gnClasses": classes,
        "gnShortTrackPct": round(100 * classes.get("SHORT_TRACK", 0) / len(gn), 1),
        "sharedWeekends": [{"saturday": g["date"], "sunday": g["sharedWithCup"], "track": g["track"]} for g in gn if g["sharedWithCup"]],
        "gnSource": f"real {src_year} schedule" + ("" if src_year == year else " (1987 unverified)"),
        "dropped": dropped,
    }

for venue, years in sorted(missing_venues.items()):
    report["researchTasks"].append({"venue": venue, "realSeasons": sorted(years), "task": "Not in the verified track register (docs/canon/schedules/tracks.json). Research the configuration (length, surface, shape, years) before it can be scheduled."})
report["researchTasks"].append({"venue": "1987 second-division schedule", "task": "No verified source for the real 1987 schedule; 1987 uses the real 1988 venues on the matching 1987 weekends, with neutral race names."})
report["rules"] = [
    "Grand National races run on Saturdays; Cup races on Sundays.",
    "A Grand National race at a Cup venue within ten days of the Cup race there joins that weekend (Saturday before the Sunday race).",
    "Short track = a layout under 1 mile (src/lib/track-class.ts). A majority of every Grand National schedule is short tracks.",
    "No venue is scheduled more than three times in a season.",
]
json.dump(report, open(os.path.join(OUT, "schedule-report.json"), "w"), indent=1, ensure_ascii=False)
print(json.dumps({y: {k: v for k, v in r.items() if k in ("gnRaces", "gnClasses", "gnShortTrackPct")} for y, r in report["years"].items()}, indent=1))
