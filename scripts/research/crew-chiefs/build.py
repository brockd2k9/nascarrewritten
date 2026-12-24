"""Build src/simulation/data/crew-chiefs-researched.json. See README.md.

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
SKIP = {(1979, "17"), (1985, "21", "Pearson Racing"), "Mike Beat", "Kenny Wallace"}
SAME = {"Dennis Connor": "Dennis Conner", "Steve Loyd": "Steve Lloyd", "D.K. Ulrich": "D. K. Ulrich"}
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


found = collections.defaultdict(lambda: collections.defaultdict(set))  # (chief, team) -> year -> car numbers
for title, text in articles(sys.argv[1]):
    m = re.match(r"(\d{4}) NASCAR (Grand National|Winston Cup) Series$", title)
    if not m or not 1949 <= int(m[1]) <= 1991:
        continue
    y, cars = int(m[1]), lineup(int(m[1]))
    for tb in re.findall(r"\n\{\|.*?\n\|\}", text, re.S):
        if not re.search(r"!\s*Crew Chief", tb, re.I):
            continue
        g = grid(tb)
        head = [clean(c).lower() for c in g[0]]
        at = {k: next((i for i, c in enumerate(head) if k in c), None) for k in ("team", "no.", "driver", "crew chief")}
        for r in g[1:]:
            cell = lambda k: clean(r[at[k]]) if at[k] is not None and at[k] < len(r) else ""
            who, team, no = chief(cell("crew chief")), cell("team"), re.sub(r"<<([^;]*);.*", r"\1", cell("no."))
            drv = norm(re.sub(r"<<.*?>>|\(R\)|//.*", "", cell("driver")))
            if not who or who.startswith("{{") or not drv or who in SKIP or (y, no) in SKIP or (y, no, team) in SKIP:
                continue
            hit = collections.Counter({t: n for (d, t, k), n in cars.items() if k == no and d == drv})
            if not hit:
                for (d, t, k), n in cars.items():
                    if k == no and norm(t)[:6] == norm(team)[:6]:
                        hit[t] += n
            if hit:
                found[(who, hit.most_common(1)[0][0])][y].add(no)

rows = []
for (who, team), years in found.items():
    ys = sorted(years)
    runs = [[ys[0], ys[0]]]
    for y in ys[1:]:
        if y == runs[-1][1] + 1:
            runs[-1][1] = y
        else:
            runs.append([y, y])
    for a, b in runs:
        nos = sorted({n for y in range(a, b + 1) for n in years[y]}, key=lambda n: (len(n), n))
        span = f"{a}" if a == b else f"{a}–{b}"
        rows.append((who, team, a, b, f"Wikipedia, {span} Cup season article{'' if a == b else 's'}: crew chief of the No. {', '.join(nos)} car."))

# Before 1978 the season articles name almost none: what the people's own articles say.
for who, team, a, b, src in json.load(open(os.path.join(os.path.dirname(__file__), "early.json"))):
    rows.append((who, team, a, b, src))

# Years the hand-checked list in crew-chiefs.ts already gives.
have = collections.defaultdict(set)
ts = open(f"{ROOT}/src/simulation/crew-chiefs.ts").read()
for slug, team, a, b in re.findall(r'slug: "([^"]+)", team: "([^"]+)", startYear: (\d+), endYear: (\d+)', ts):
    have[(slug, team)] |= set(range(int(a), int(b) + 1))

out = []
for who, team, a, b, src in sorted(rows, key=lambda r: (r[2], r[0], r[1])):
    slug, tslug = SLUGS.get(who, slugify(who)), slugify(team)
    first, last = who.rsplit(" ", 1) if not who.endswith(" Sr.") else who.split(" ", 1)
    y = a
    while y <= b:
        if y in have[(slug, tslug)]:
            y += 1
            continue
        e = y
        while e + 1 <= b and e + 1 not in have[(slug, tslug)]:
            e += 1
        have[(slug, tslug)] |= set(range(y, e + 1))
        out.append(dict(firstName=first, lastName=last, slug=slug, team=tslug, startYear=y, endYear=e, source=src))
        y = e + 1
with open(f"{ROOT}/src/simulation/data/crew-chiefs-researched.json", "w") as f:
    f.write("[\n" + ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in out) + "\n]\n")
print(len(out), "pairings,", len({r["slug"] for r in out}), "people")
