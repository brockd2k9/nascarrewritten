"""Build src/simulation/data/crew-chiefs.json. See README.md.

Usage (from the repository root): python3 -I scripts/research/crew-chiefs/build.py XMLDIR
"""
import collections, glob, html, json, os, re, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
norm = lambda s: re.sub(r"[^a-z0-9]", "", re.sub(r"\b(jr|sr|iii)\b", "", s.lower()))
slugify = lambda s: re.sub(r"[^a-z0-9]+", "-", re.sub(r"&", " and ", re.sub(r"[.']", "", s.lower()))).strip("-")


def articles(d):
    for f in sorted(glob.glob(os.path.join(d, "*.xml"))):
        for m in re.finditer(r"<page>.*?<title>(.*?)</title>.*?<text[^>]*>(.*?)</text>.*?</page>", open(f).read(), re.S):
            yield html.unescape(m[1]), html.unescape(m[2])


def clean(s):
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"\{\{tooltip\|([^|}]*)\|([^}]*)\}\}", r"<<\1;\2>>", s, flags=re.I)
    s = re.sub(r"</?small>|''+", "", re.sub(r"<br\s*/?>", " // ", s, flags=re.I))
    s = re.sub(r"\[\[(?:[^\]|]+\|)?([^\]]*)\]\]", r"\1", s)
    return re.sub(r"\s+", " ", s).strip()


def grid(t):
    """A wiki table as rows of cells, with row and column spans filled in."""
    rows, span = [], {}
    for chunk in re.split(r"\n\|-[^\n]*", t):
        cells = []
        for line in re.split(r"\n(?=[|!])", chunk):
            line = line.strip("\n")
            if not line or line.startswith(("{|", "|}", "|+")) or line[0] not in "|!":
                continue
            for c in re.split(r"\|\||!!", line[1:]):
                m = re.match(r"\s*((?:rowspan|colspan|style|align|class|scope|width)[^|\[\{]*)\|(?!\|)(.*)$", c, re.S | re.I)
                at, body = (m[1], m[2]) if m else ("", c)
                rs, cs = (re.search(k + r'\s*=\s*"?\s*(\d+)', at, re.I) for k in ("rowspan", "colspan"))
                cells.append((body.strip(), int(rs[1]) if rs else 1, int(cs[1]) if cs else 1))
        if not cells:
            continue
        row = []

        def fill():
            while len(row) in span and span[len(row)][1] > 0:
                c = span[len(row)]
                c[1] -= 1
                row.append(c[0])

        for body, r, c in cells:
            fill()
            for _ in range(c):
                span[len(row)] = [body, r - 1]
                row.append(body)
        fill()
        rows.append(row)
    return rows


# Left out: the article's entry is garbled, or names someone who cannot be meant.
SKIP = {(1979, "17"), (1979, "11", "Junior Johnson & Associates"), (1985, "21", "Pearson Racing"), "Mike Beat", "Kenny Wallace"}
SAME = {"Dennis Connor": "Dennis Conner", "Steve Loyd": "Steve Lloyd", "Shelton Pittmann": "Runt Pittman", "D.K. Ulrich": "D. K. Ulrich"}
# A namesake in the register is someone else; or the register spells it another way.
SLUGS = {"Bob Johnson": "bob-johnson-crew-chief", "Bud Moore": "bud-moore-owner", "D. K. Ulrich": "dk-ulrich"}


def chief(cell):
    """The crew chief of a cell; of several, the one with the most races (None if that is not given)."""
    out = []
    for p in cell.split("//"):
        m = re.match(r"\s*(.*?)\s*(?:<<(\d+);.*?>>)?\s*$", p)
        out.append((SAME.get(m[1], m[1]), int(m[2]) if m[2] else 0))
    if len(out) == 1:
        return out[0][0]
    return max(out, key=lambda x: x[1])[0] if all(n for _, n in out) else None


def lineup(y):
    c = collections.Counter()
    for r in json.load(open(f"{ROOT}/docs/canon/schedules/{y}.json"))["races"]:
        for d, t, n, _ in r.get("entries", []):
            if t:
                c[(norm(d or ""), t, n)] += 1
    return c


def tables(text):
    """Rows of the season article's tables that have a crew chief column."""
    for tb in re.findall(r"\n\{\|.*?\n\|\}", text, re.S):
        if not re.search(r"!\s*Crew Chief", tb, re.I):
            continue
        g = grid(tb)
        head = [clean(c).lower() for c in g[0]]
        at = {k: next((i for i, c in enumerate(head) if k in c), None) for k in ("team", "no.", "driver", "crew chief")}
        for r in g[1:]:
            yield {k: clean(r[i]) if i is not None and i < len(r) else "" for k, i in at.items()}


strip = lambda s: re.sub(r"<<([^;]*);[^>]*>>?", "", s).strip()
key = lambda team: norm(strip(team).split("//")[0])[:9]
seasons = {}
for title, text in articles(sys.argv[1]):
    m = re.match(r"(\d{4}) .*NASCAR.*(Grand National|Cup) Series$", title)
    if m and int(m[1]) >= 1949:
        seasons[int(m[1])] = text

numbers = collections.defaultdict(set)  # (chief, team slug, year) -> car numbers
jobs = collections.defaultdict(dict)  # chief -> team slug -> set of years
career = collections.defaultdict(set)  # chief -> years named in any season table
elsewhere = collections.defaultdict(set)  # chief -> (team, year) of jobs begun after 1991
names = collections.defaultdict(dict)  # chief -> what the article calls the team -> team slug
for y in sorted(seasons):
    cars = lineup(y) if y <= 1991 else None
    for r in tables(seasons[y]):
        team, no = r["team"], re.sub(r"<<([^;]*);.*", r"\1", r["no."])
        if cars is None:
            for who in {SAME.get(n, n) for n in (strip(p) for p in r["crew chief"].split("//"))}:
                if who in jobs:
                    career[who].add(y)
                    # The same job, still going: the team keeps its place in the register.
                    if key(team) in names[who]:
                        jobs[who][names[who][key(team)]].add(y)
                    else:
                        elsewhere[who].add((key(team), y))
            continue
        who, drv = chief(r["crew chief"]), norm(re.sub(r"<<.*?>>|\(R\)|//.*", "", r["driver"]))
        if not who or who.startswith("{{") or not drv or who in SKIP or (y, no) in SKIP or (y, no, team) in SKIP:
            continue
        hit = collections.Counter({t: n for (d, t, k), n in cars.items() if k == no and d == drv})
        if not hit:
            for (d, t, k), n in cars.items():
                if k == no and norm(t)[:6] == norm(team)[:6]:
                    hit[t] += n
        if hit:
            t = slugify(hit.most_common(1)[0][0])
            jobs[who].setdefault(t, set()).add(y)
            career[who].add(y)
            numbers[(who, t, y)].add(no)
            names[who][key(team)] = t

# What the people's own articles and the NASCAR Hall of Fame say (read by hand).
documented = json.load(open(f"{ROOT}/scripts/research/crew-chiefs/documented.json"))
out = []
for who in sorted(set(jobs) | set(documented)):
    doc = documented.get(who, {})
    runs = []
    for team, a, b, src in doc.get("jobs", []):
        runs.append([slugify(team), a, b, src])
    busy = {(t, y) for t, ys in jobs[who].items() for y in ys} | {(t, y) for t, a, b, _ in runs for y in range(a, b + 1)} | elsewhere[who]
    for team, ys in jobs[who].items():
        # One job runs on through seasons the tables leave out, unless he worked elsewhere in between.
        left = sorted(y for y in ys if not any(t == team and a <= y <= b for t, a, b, _ in runs))
        mine = []
        for y in left:
            if mine and not any(t != team and mine[-1][1] < z < y for t, z in busy) and not any(t == team and mine[-1][1] < a < y for t, a, b, _ in runs):
                mine[-1][1] = y
            else:
                mine.append([y, y])
        # A job is listed here only if it began by 1991; later ones belong to seasons not planned yet.
        runs += [[team, a, b, "Wikipedia's Cup season articles."] for a, b in mine if a <= 1991]
    runs.sort(key=lambda r: (r[1], r[2], r[0]))
    years = career[who] | {y for r in runs for y in r[1:3]} | set(doc.get("career", []))
    first, last = who.split(" ", 1) if who.endswith(" Sr.") else who.rsplit(" ", 1)
    out.append(dict(firstName=first, lastName=last, slug=SLUGS.get(who, slugify(who)), careerFrom=min(years), careerTo=max(years),
                    jobs=[dict(team=t, startYear=a, endYear=b, source=src, cars={str(y): sorted(numbers[(who, t, y)]) for y in range(a, b + 1) if numbers.get((who, t, y))}) for t, a, b, src in runs]))
out.sort(key=lambda c: (c["careerFrom"], c["slug"]))
with open(f"{ROOT}/src/simulation/data/crew-chiefs.json", "w") as f:
    f.write("[\n" + ",\n".join("  " + json.dumps(c, ensure_ascii=False) for c in out) + "\n]\n")
print(len(out), "crew chiefs,", sum(len(c["jobs"]) for c in out), "jobs")
