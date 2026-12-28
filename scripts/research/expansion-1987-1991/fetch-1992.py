"""
Fetch the real 1992 Cup and second-series race results from DriverAverages.com
(research only: real-life history, not canon).

  python3 scripts/research/expansion-1987-1991/fetch-1992.py [cache-dir]

Writes docs/canon/expansion-1987-1991/real-1992-driveraverages.json:
  {"cup": [race...], "exhibitions": [race...], "secondSeries": [race...]}
each race {id, url, venue (the source's short name), name, track, date, round, results: [{finish, start, number,
driver, make, laps, led, status, team}]} with DriverAverages' own names (the
same names the 1949-1991 lineups use). Pages are cached in cache-dir (default:
a temporary folder) and parsed as text; nothing in them is executed.
"""
import html
import json
import os
import re
import sys
import tempfile
import time
import urllib.request

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "..", "docs", "canon", "expansion-1987-1991", "real-1992-driveraverages.json")
# The source's venue names that changed since the 1987-1991 files were fetched.
VENUE = {"Atlanta (EchoPark)": "Atlanta"}
GN = os.path.join(os.path.dirname(OUT), "real-gn-results.json")
BASE = "https://www.driveraverages.com"
CUP = [f"{BASE}/nascar/race.php?sked_id=1992{n:03d}" for n in range(1, 30)]
EXHIBITIONS = [f"{BASE}/nascar/race.php?sked_id=1992{n}" for n in (101, 102, 103, 104, 105)]
SECOND = [f"{BASE}/nascar_secondseries/race.php?sked_id=1992{n}" for n in range(501, 532)]


def clean(s):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s))).strip()


def get(url, cache):
    path = os.path.join(cache, re.sub(r"\W", "_", url.split("//")[1]))
    if not os.path.exists(path) or os.path.getsize(path) < 20000:
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "research-client"})
                body = urllib.request.urlopen(req, timeout=60).read()
                open(path, "wb").write(body)
                break
            except Exception:
                time.sleep(2 * (attempt + 1))
        time.sleep(0.3)
    return open(path, encoding="utf-8", errors="replace").read()


def parse(url, t):
    m = re.search(r"<title>1992 ([^:]*) Results: (.*?) \((Winston Cup|Busch) Series\)", t)
    if not m:
        raise SystemExit(f"Unexpected page: {url}")
    txt = clean(re.sub(r"<script.*?</script>", "", t, flags=re.S))
    rnd = re.search(r"Race (\d+) of the 1992", txt)
    table = t[t.find("<th>Finish</th>"):]
    table = table[: table.find("</tbody>")]
    rows = []
    for tr in re.findall(r'<tr class="bgr.*?</tr>', table, flags=re.S):
        c = [clean(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S)]
        if len(c) < 10:
            continue
        num = lambda s: int(s) if s.isdigit() else None
        rows.append({"finish": num(c[0]), "start": num(c[1]), "number": c[2].lstrip("#").strip(), "driver": c[3], "make": c[4], "laps": num(c[6]), "led": num(c[7]), "status": c[8], "team": c[9] if c[9] not in ("", "-") else None})
    return {
        "id": url.split("=")[-1],
        "url": url,
        "venue": VENUE.get(html.unescape(m.group(1)), html.unescape(m.group(1))),
        "name": html.unescape(m.group(2)),
        "track": re.search(r"Race Track: (.*?) Date:", txt).group(1),
        "date": re.search(r"Date: \w+, (\w+ \d+, 1992)", txt).group(1),
        "round": int(rnd.group(1)) if rnd else None,
        "results": rows,
    }


def main():
    cache = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
    out = {
        "source": "DriverAverages.com 1992 race results (Cup: /nascar, second series: /nascar_secondseries), retrieved 2026-12-27. Research reference only: real-life history, not canon. Team is null where the source gives none.",
        "retrieved": "2026-12-27",
    }
    for key, urls in (("cup", CUP), ("exhibitions", EXHIBITIONS), ("secondSeries", SECOND)):
        out[key] = [parse(u, get(u, cache)) for u in urls]
        print(key, len(out[key]), sum(len(r["results"]) for r in out[key]))
    json.dump(out, open(OUT, "w"), indent=1, ensure_ascii=False)
    open(OUT, "a").write("\n")
    # The second series in the form of real-gn-results.json (1987-1991), for
    # the Grand National lineup and ratings builders.
    gn = json.load(open(GN))
    gn["seasons"]["1992"] = [{"id": r["id"], "venue": r["venue"], "date": r["date"], "name": r["name"], "results": r["results"]} for r in out["secondSeries"]]
    json.dump(gn, open(GN, "w"), indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
