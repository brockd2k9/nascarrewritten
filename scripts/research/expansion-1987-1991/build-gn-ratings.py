"""
Starting ratings for Grand National drivers (docs/canon/expansion-1987-1991/gn-ratings.json).

Drivers who have no Cup rating on file (docs/canon/schedules/ratings.json) get
raw speed and qualifying estimated from their real second-series results
(real-gn-results.json, research only), on the Cup scale:

- For each season, a driver's effect is the average of their field-position
  scores (+1 for a win, -1 for last; races where the car broke count only
  through the start), over that season and the ones before it on file, each
  year back counting half, pulled toward 0 by 5 ordinary starts.
- The effect is put on the Cup scale with a straight line fitted to the
  drivers who have both a Cup rating for that season and 8 or more second-
  series starts, so a Grand National regular rates against Cup drivers.
- A new value is kept only when it moves by 2 or more (as the Cup estimates).

Fictional drivers' ratings are the administrator's (ALTERNATE_HISTORY): see
FICTIONAL. All values are simulation inputs, never public statistics.

  python3 scripts/research/expansion-1987-1991/build-gn-ratings.py
"""
import collections, json, statistics

DIR = "docs/canon/expansion-1987-1991"
BREAKDOWN = ("engine", "transmission", "rear end", "oil", "overheating", "valve", "piston", "clutch", "axle", "ignition", "fuel", "camshaft", "crankshaft", "electrical", "water pump", "rocker arm", "head gasket", "vibration", "battery", "brakes", "suspension", "steering", "radiator", "drive shaft", "distributor", "alternator", "fan belt", "gear", "bearing", "hub", "wheel", "flagged", "accident", "crash")
PRIOR = 5

def pos_score(pos, field):
    return 1 - 2 * (pos - 1) / (field - 1) if field > 1 else 0

def main():
    real = json.load(open(f"{DIR}/real-gn-results.json"))["seasons"]
    cup = json.load(open("docs/canon/schedules/ratings.json"))["drivers"]
    slug = lambda n: "".join(c if c.isalnum() else "-" for c in n.lower().replace(".", "").replace("'", "")).strip("-").replace("--", "-")
    def cup_value(s, attr, year):
        v = None
        for y, x in cup.get(s, {}).get(attr, []):
            if y <= year:
                v = x
        return v
    per_year = {}
    for y in range(1987, 1993):
        speed, qual = collections.defaultdict(list), collections.defaultdict(list)
        for r in real[str(y)]:
            field = len(r["results"])
            for e in r["results"]:
                broke = (e["status"] or "").lower() != "running"
                if not broke:
                    speed[e["driver"]].append(pos_score(e["finish"], field))
                if e["start"]:
                    qual[e["driver"]].append(pos_score(e["start"], field))
                    if broke:
                        speed[e["driver"]].append(pos_score(e["start"], field) * 0.8)
        per_year[y] = (speed, qual)
    out = {"drivers": {}, "scale": {}}
    last = collections.defaultdict(dict)
    for y in range(1987, 1993):
        eff = {}
        for attr, idx in (("rawSpeed", 0), ("qualifying", 1)):
            tot, n = collections.Counter(), collections.Counter()
            for back in range(0, 5):
                yy = y - back
                if yy not in per_year:
                    continue
                w = 0.5 ** back
                for d, xs in per_year[yy][idx].items():
                    tot[d] += w * sum(xs)
                    n[d] += w * len(xs)
            eff[attr] = {d: (tot[d] / (n[d] + PRIOR), n[d]) for d in tot}
        for attr in ("rawSpeed", "qualifying"):
            pairs = [(e, cup_value(slug(d), attr, y)) for d, (e, n) in eff[attr].items() if n >= 8 and cup_value(slug(d), attr, y) is not None]
            xs, ys = [p[0] for p in pairs], [p[1] for p in pairs]
            if len(pairs) >= 8:
                mx, my = statistics.mean(xs), statistics.mean(ys)
                b = sum((x - mx) * (yv - my) for x, yv in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs)
                a = my - b * mx
            else:
                a, b = 44.0, 12.0
            out["scale"].setdefault(attr, {})[y] = {"intercept": round(a, 2), "slope": round(b, 2), "fittedOn": len(pairs)}
            for d, (e, n) in eff[attr].items():
                s = slug(d)
                if s in cup and attr in cup[s]:
                    continue  # a Cup estimate exists: it stays
                if n < 3:
                    continue  # too little evidence: unknown (neutral in the simulator)
                v = max(20, min(80, round(a + b * e)))
                prev = last[s].get(attr)
                if prev is None or abs(v - prev) >= 2:
                    out["drivers"].setdefault(s, {"name": d}).setdefault(attr, []).append([y, v])
                    last[s][attr] = v
    regulars = [vals[-1][1] for s, r in out["drivers"].items() for a, vals in r.items() if a == "rawSpeed"]
    out["typicalRawSpeed"] = round(statistics.median(regulars)) if regulars else None
    out["source"] = "Estimated from DriverAverages.com second-series results, 1987-1992 (real-gn-results.json). Simulation inputs, never public statistics."
    json.dump(out, open(f"{DIR}/gn-ratings.json", "w"), indent=1, ensure_ascii=False)
    print("drivers", len(out["drivers"]), "typical raw speed", out["typicalRawSpeed"])
    for attr, ys in out["scale"].items():
        print(attr, ys)
    top = sorted(((r["rawSpeed"][-1][1], r["name"]) for r in out["drivers"].values() if "rawSpeed" in r), reverse=True)[:12]
    print(top)

if __name__ == "__main__":
    main()
