"""
Starting ratings for the 1992 Cup newcomers
(docs/canon/expansion-1987-1991/cup-ratings-1992.json).

Every driver and team in the 1992 Cup lineups (docs/canon/schedules/1992.json)
that has no rating by 1992 in docs/canon/schedules/ratings.json (nor, for a
driver, in gn-ratings.json) gets one, estimated from the real 1992 Cup results
(real-1992-driveraverages.json, research only), on the Cup scale:

- Drivers (rawSpeed, qualifying) and teams (equipment): the average of their
  field-position scores (+1 for a win or the pole, -1 for last; a car that
  broke counts only through its start), pulled toward 0 by 5 ordinary starts,
  put on the Cup scale by a straight line fitted to the drivers / teams that
  have both a rating for 1992 and 8 or more starts that season.
- Teams (reliability): the share of the team's cars that did not break, pulled
  toward the field's share by 5 ordinary starts, on the same kind of line.

Ratings already on file are not touched: they hold into 1992 as they are.
All values are simulation inputs, never public statistics.

  python3 scripts/research/expansion-1987-1991/build-cup-ratings-1992.py
"""
import collections
import json
import os
import re
import statistics
import unicodedata

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
DIR = os.path.join(ROOT, "docs", "canon", "expansion-1987-1991")
YEAR = 1992
PRIOR = 5
MIN_FIT = 8
BREAKDOWN = ("engine", "transmission", "rear end", "oil", "overheating", "valve", "piston", "clutch", "axle", "ignition", "fuel", "camshaft", "crankshaft", "electrical", "water pump", "rocker arm", "head gasket", "vibration", "battery", "brakes", "suspension", "steering", "radiator", "drive shaft", "distributor", "alternator", "fan belt", "gear", "bearing", "hub", "wheel", "flagged")


def slug(s):
    """src/lib/slug.ts slugify."""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower().replace("&", " and ")
    s = re.sub(r"['’.]", "", s)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:80]


def value_in(periods, year):
    v = None
    for y, x in periods or []:
        if y <= year:
            v = x
    return v


def pos_score(pos, field):
    return 1 - 2 * (pos - 1) / (field - 1) if field > 1 else 0


def fit(pairs, fallback):
    if len(pairs) < MIN_FIT:
        return fallback
    xs, ys = [p[0] for p in pairs], [p[1] for p in pairs]
    mx, my = statistics.mean(xs), statistics.mean(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx if sxx else 0
    return my - b * mx, b


def main():
    cup = json.load(open(os.path.join(ROOT, "docs", "canon", "schedules", "ratings.json")))
    gn = json.load(open(os.path.join(DIR, "gn-ratings.json")))["drivers"]
    real = json.load(open(os.path.join(DIR, "real-1992-driveraverages.json")))
    lineups = json.load(open(os.path.join(ROOT, "docs", "canon", "schedules", f"{YEAR}.json")))["races"]

    def rated(group, s, attr):
        return value_in(cup[group].get(s, {}).get(attr), YEAR) is not None or (group == "drivers" and value_in(gn.get(s, {}).get(attr), YEAR) is not None)

    need = {"drivers": {}, "teams": {}}
    for r in lineups:
        for driver, team, _, _ in r["entries"]:
            for attr in ("rawSpeed", "qualifying"):
                if not rated("drivers", slug(driver), attr):
                    need["drivers"].setdefault(slug(driver), {"name": driver, "attrs": set()})["attrs"].add(attr)
            if team:
                for attr in ("equipment", "reliability"):
                    if not rated("teams", slug(team), attr):
                        need["teams"].setdefault(slug(team), {"name": team, "attrs": set()})["attrs"].add(attr)

    # Scores from every real 1992 race, points races and exhibitions alike.
    speed, qual, equip, ok = (collections.defaultdict(list) for _ in range(4))
    for race in real["cup"] + real["exhibitions"]:
        field = len(race["results"])
        for e in race["results"]:
            status = (e["status"] or "").lower()
            broke = status != "running"
            mech = any(k in status for k in BREAKDOWN)
            d, t = slug(e["driver"]), slug(e["team"]) if e["team"] else None
            if e["start"]:
                qual[d].append(pos_score(e["start"], field))
            s = pos_score(e["finish"], field) if not broke else (pos_score(e["start"], field) * 0.8 if e["start"] else None)
            if s is not None:
                speed[d].append(s)
                if t:
                    equip[t].append(s)
            if t:
                ok[t].append(0 if mech else 1)

    shrunk = lambda xs, centre=0.0: (sum(xs) + PRIOR * centre) / (len(xs) + PRIOR)
    field_ok = statistics.mean([x for xs in ok.values() for x in xs])
    out = {"year": YEAR, "drivers": {}, "teams": {}, "scale": {}}
    for group, attr, scores, centre in (("drivers", "rawSpeed", speed, 0.0), ("drivers", "qualifying", qual, 0.0), ("teams", "equipment", equip, 0.0), ("teams", "reliability", ok, field_ok)):
        pairs = []
        for s, xs in scores.items():
            v = value_in(cup[group].get(s, {}).get(attr), YEAR)
            if v is not None and len(xs) >= MIN_FIT:
                pairs.append((shrunk(xs, centre), v))
        a, b = fit(pairs, (50.0, 12.0))
        out["scale"][attr] = {"intercept": round(a, 2), "slope": round(b, 2), "fittedOn": len(pairs)}
        for s, info in need[group].items():
            if attr not in info["attrs"]:
                continue
            xs = scores.get(s, [])
            v = max(20, min(80, round(a + b * shrunk(xs, centre))))
            out[group].setdefault(s, {"name": info["name"], "starts": len(xs)})[attr] = [[YEAR, v]]
    out["source"] = "Estimated from the real 1992 Cup results on DriverAverages.com (real-1992-driveraverages.json) for drivers and teams with no rating on file by 1992. Simulation inputs, never public statistics."
    path = os.path.join(DIR, "cup-ratings-1992.json")
    json.dump(out, open(path, "w"), indent=1, ensure_ascii=False)
    open(path, "a").write("\n")
    print(len(out["drivers"]), "drivers,", len(out["teams"]), "teams;", out["scale"])
    for g in ("drivers", "teams"):
        for s, r in sorted(out[g].items(), key=lambda kv: -kv[1]["starts"])[:6]:
            print(" ", g, r)


if __name__ == "__main__":
    main()
