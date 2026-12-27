"""
Grand National entry lists, 1987-1992 (docs/canon/expansion-1987-1991/gn-YYYY.json).

Reads the real second-series results (real-gn-results.json, research only) and
writes each Grand National race's starting lineup into its "entries", in the
same form as the Cup files: [driver, team, car number, make].

- A race held in reality (its "basis" names the real race) takes that race's
  field: every car that started, with its real number and make.
- A race added in this universe takes the season's regulars (drivers who
  started at least REGULAR of the real races) who raced at the real race just
  before or just after its date, each in their ride from the nearer one.
- Teams: the source names a team for about a third of the cars. A car without
  one takes the team the same driver ran with the same number elsewhere that
  season; otherwise the team stays unknown (null). Nothing is guessed.
- Fictional drivers approved by the administrator are added from FICTIONAL.

Lineups are starting points, not canon: the expansion loader enters them as
draft entries; exclusions (deaths, retirements, closed teams) apply there.

  python3 scripts/research/expansion-1987-1991/build-gn-entries.py
"""
import collections, datetime, json, re

DIR = "docs/canon/expansion-1987-1991"
REGULAR = 0.35
MONTHS = {m: i for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}

# Fictional drivers the administrator created (name, first season, last season or None, why).
FICTIONAL = [
    ("Blake Roberts", 1989, None, "The administrator's fictional driver (December 27, 2026): Fireball Roberts's son, a driver of big potential working his way up, entering the Grand National Series in 1989."),
]

# The source's short venue names for the tracks on our schedules.
VENUE = {
    "Daytona International Speedway": "Daytona", "Hickory Speedway": "Hickory", "Hickory Motor Speedway": "Hickory",
    "North Carolina Motor Speedway": "Rockingham", "Martinsville Speedway": "Martinsville", "Darlington Raceway": "Darlington",
    "Bristol International Raceway": "Bristol", "Langley Field Speedway": "Langley", "South Boston Speedway": "South Boston",
    "Fairgrounds Speedway": "Nashville Fairgrounds", "Charlotte Motor Speedway": "Charlotte", "Dover Downs International Speedway": "Dover",
    "Oxford Plains Speedway": "Oxford Plains", "Richmond International Raceway": "Richmond", "Richmond Fairgrounds Raceway": "Richmond",
    "Atlanta Motor Speedway": "Atlanta", "Atlanta International Raceway": "Atlanta", "North Wilkesboro Speedway": "North Wilkesboro",
}
NEAR_DAYS = 45

# Rides decided for fictional drivers:
# (name, season) -> (team, car number, make, why, second car?, who decided[, approved?]).
# A ride in a car already in the field takes it over; whoever had it loses
# those entries. A second car is added to the team and displaces nobody.
RIDES = {
    ("Blake Roberts", 1989): ("Frank Cicci Racing", "34", "Buick", "In reality the No. 34 had no settled driver in 1989 (Jimmy Spencer in 17 races, then Randy LaJoie in 12), so a team already rotating drivers signs the rookie. A winning car: Spencer won three races in it.", False, "Picked by Claude at the administrator's request (December 27, 2026)."),
    ("Blake Roberts", 1990): ("Frank Cicci Racing", "34", "Buick", "Blake stays with Frank Cicci Racing. In reality the No. 34 again had no settled driver in 1990 (Jack Sprague in 21 races, Clifford Allison in 5), so he keeps it.", False, "The administrator kept him at Cicci (December 27, 2026)."),
    ("Blake Roberts", 1991): ("Cicci-Welliver Racing", "84", "Buick", "Blake stays with the team, which in reality became Cicci-Welliver Racing in 1991 and put Todd Bodine in the No. 34 full-time. Rather than push Bodine out, the team runs a second Buick for Blake as the No. 84, a number it really used for Bodine once that year.", True, "The administrator kept him at Cicci (December 27, 2026); the second car and its number were picked by Claude."),
    ("Blake Roberts", 1992): ("Cicci-Welliver Racing", "84", "Buick", "Blake keeps the Cicci-Welliver No. 84 Buick, the team's second car beside Todd Bodine's No. 34 (which in reality ran full-time again in 1992). A carry-forward of the 1991 ride; a Cup offer from the silly season would replace it.", True, "Carried forward from the administrator's decision to keep him in the No. 84 (December 27, 2026); 1992 not yet reviewed.", False),
}

def real_date(s, year):
    m = re.match(r"([A-Za-z]+) (\d+), (\d{4})", s)
    return datetime.date(int(m.group(3)), MONTHS[m.group(1)], int(m.group(2)))

def main():
    real = json.load(open(f"{DIR}/real-gn-results.json"))["seasons"]
    report = {}
    for year in range(1987, 1993):
        races = real[str(year)]
        for r in races:
            r["day"] = real_date(r["date"], year)
        races.sort(key=lambda r: r["day"])
        # Teams known for a driver and number this season.
        known = collections.defaultdict(collections.Counter)
        for r in races:
            for e in r["results"]:
                if e["team"]:
                    known[(e["driver"], e["number"])][e["team"]] += 1
        def team_of(e):
            if e["team"]:
                return e["team"]
            c = known.get((e["driver"], e["number"]))
            return c.most_common(1)[0][0] if c else None
        def entry(e):
            return [e["driver"], team_of(e), e["number"], e["make"]]
        starts = collections.Counter(e["driver"] for r in races for e in r["results"])
        regulars = {d for d, n in starts.items() if n >= REGULAR * len(races)}

        path = f"{DIR}/gn-{year}.json"
        gn = json.load(open(path))
        used = set()
        inferred = unknown = 0
        displaced = collections.Counter()
        for race in gn["races"]:
            day = datetime.date.fromisoformat(race["date"])
            race["entries"], race["entriesFrom"] = [], None
            race.pop("entryNote", None)
            if race.get("notes") == []:
                race.pop("notes")
            m = re.match(r"real (\d{4}) race \((.+), ([A-Za-z]+) (\d+)\)", race["basis"])
            src = None
            if m and int(m.group(1)) == year:
                want = datetime.date(year, MONTHS[m.group(3)], int(m.group(4)))
                exact = [r for r in races if r["day"] == want and r["id"] not in used]
                src = exact[0] if len(exact) == 1 else None
            if src is None:
                # The real race of the same year at the same venue nearest this date (sources differ on some dates).
                venue = VENUE.get(race["track"])
                cands = [r for r in races if venue and r["venue"] == venue and r["id"] not in used and abs((r["day"] - day).days) <= NEAR_DAYS]
                src = min(cands, key=lambda r: abs((r["day"] - day).days)) if cands else None
            if src is not None:
                used.add(src["id"])
                field = sorted(src["results"], key=lambda e: e["start"] or 999)
                race["entries"] = [entry(e) for e in field]
                race["entriesFrom"] = f"real {year} race ({src['name']}, {src['date']}): its starting field"
            else:
                before = [r for r in races if r["day"] < day][-1:]
                after = [r for r in races if r["day"] > day][:1]
                near = sorted(before + after, key=lambda r: abs((r["day"] - day).days))
                rides = {}
                for r in near:
                    for e in r["results"]:
                        if e["driver"] in regulars and e["driver"] not in rides:
                            rides[e["driver"]] = e
                race["entries"] = [entry(e) for e in sorted(rides.values(), key=lambda e: (e["start"] or 999))]
                race["entriesFrom"] = "the season's regulars at the real races either side of this date (" + " and ".join(f"{r['name']}, {r['date']}" for r in near) + ")"
            for name, first, last, _ in FICTIONAL:
                if first <= year and (last is None or year <= last):
                    ride = RIDES.get((name, year))
                    if ride:
                        car = [] if ride[4] else [e for e in race["entries"] if e[1] == ride[0] and e[2] == ride[1]]
                        if car:
                            displaced[car[0][0]] += 1
                            car[0][0] = name
                            continue
                        race["entries"].append([name, ride[0], ride[1], ride[2]])
                    else:
                        race["entries"].append([name, None, None, None])
            numbers = [e[2] for e in race["entries"] if e[2]]
            dup = [n for n, c in collections.Counter(numbers).items() if c > 1]
            if dup:
                race["entryNote"] = f"Car number repeated in the real field: {', '.join(dup)}."
            for e in race["entries"]:
                if e[1] is None:
                    unknown += 1
        # A seventh field False marks a ride carried forward and not yet reviewed (entered as a proposal).
        gn["rides"] = [{"driver": n, "team": r[0], "carNumber": r[1], "make": r[2], "why": r[3], "secondCar": r[4], "decision": r[5], "displaced": dict(displaced), **({"approved": False} if len(r) > 6 and not r[6] else {})} for (n, y), r in RIDES.items() if y == year]
        if not gn["rides"]:
            gn.pop("rides")
        gn["fictionalDrivers"] = [{"name": n, "firstSeason": f, "lastSeason": l, "why": w} for n, f, l, w in FICTIONAL if f <= year and (l is None or year <= l)]
        json.dump(gn, open(path, "w"), indent=1, ensure_ascii=False)
        open(path, "a").write("\n")
        total = sum(len(r["entries"]) for r in gn["races"])
        report[year] = {"entries": total, "teamUnknown": unknown, "drivers": len({e[0] for r in gn["races"] for e in r["entries"]}), "regulars": len(regulars), "realRacesUsed": len(used)}
        print(year, report[year])

if __name__ == "__main__":
    main()
