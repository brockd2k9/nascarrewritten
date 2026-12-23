"""Extract car sponsors named in Wikipedia wikitext (Special:Export XML batches).

Usage: python3 -I extract_sponsors.py OUT.json XML...
Each candidate is a company named next to a sponsor word ("sponsored by X",
"X sponsorship", "the X-sponsored car", "sponsor X", infobox sponsor fields),
in a sentence (or section) that gives a year between 1949 and 2025.
"""
import html, json, re, sys
from collections import defaultdict

OUT, FILES = sys.argv[1], sys.argv[2:]


def pages(xml):
    for m in re.finditer(r"<page>.*?<title>(.*?)</title>.*?<text[^>]*>(.*?)</text>.*?</page>", xml, re.S):
        yield html.unescape(m.group(1)), html.unescape(m.group(2))


def clean(t):
    t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    t = re.sub(r"<ref[^>]*/>", "", t)
    t = re.sub(r"<ref[^>]*>.*?</ref>", "", t, flags=re.S)
    t = re.sub(r"\{\{(?:[Cc]ite|[Ss]fn|[Ee]fn|[Cc]itation|[Rr]efn)[^{}]*\}\}", "", t)
    t = re.sub(r"\{\{(?:[Tt]ooltip|[Aa]bbr)\|([^|{}]*)\|[^{}]*\}\}", r"\1", t)
    t = re.sub(r"'{2,}", "", t)
    t = re.sub(r"<br\s*/?>", ", ", t)
    t = re.sub(r"<[^>]+>", "", t)
    return t


LINK = re.compile(r"\[\[([^\]|]+)(?:\|([^\]]*))?\]\]")
YEAR = re.compile(r"\b(19[4-9]\d|20[0-2]\d)\b")
# A company name as written: capitalised words (and &, -, ', digits), up to six words.
WORD = r"(?:[A-Z0-9][\w.&'’!-]*|&|of|the|and|de|n')"
NAME = rf"(?:{WORD}(?:\s+{WORD}){{0,5}})"
STOP = {
    "the", "a", "an", "he", "she", "his", "her", "they", "their", "it", "its", "in", "on", "at", "for", "with", "from", "by", "as", "and", "but", "after",
    "before", "during", "when", "while", "this", "that", "these", "those", "which", "who", "also", "primary", "associate", "major", "title", "full-time",
    "part-time", "new", "longtime", "long-time", "sponsor", "sponsors", "sponsorship", "sponsored", "team", "car", "cars", "driver", "drivers", "owner",
    "season", "seasons", "race", "races", "series", "cup", "nascar", "winston cup", "sprint cup", "grand national", "busch series", "xfinity series",
    "truck series", "craftsman truck series", "arca", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
    "november", "december", "however", "although", "though", "originally", "eventually", "later", "first", "last", "next", "other", "several", "various",
    "multiple", "corporate", "personal", "unsponsored", "no", "without", "number", "no.", "rookie", "daytona", "daytona 500", "talladega", "charlotte",
    "darlington", "bristol", "martinsville", "richmond", "dover", "pocono", "michigan", "atlanta", "rockingham", "north wilkesboro", "chevrolet", "ford",
    "dodge", "pontiac", "toyota", "buick", "oldsmobile", "mercury", "plymouth", "chrysler", "hudson", "nash", "chevy", "american", "us", "u.s.", "usa",
    "united states", "funding", "money", "indycar", "indycar series", "champ car", "cart", "formula one", "irl", "imsa", "usac", "arca menards series", "lack", "sponsors.", "car owner", "both", "each", "all", "one", "two", "three", "some", "many", "most", "only",
}
BAD_END = re.compile(r"\b(Racing|Motorsports|Motorsport|Enterprises|Engineering|Speedway|Raceway|Series|500|400|600|Cup|Championship|Award|Team|Teams|Inc\.?\s+Racing)$")


def ok(name, people, linked=False):
    n = name.strip(" ,.;:'\"()-–")
    n = re.sub(r"^(?:the|a|an)\s+", "", n, flags=re.I)
    n = re.sub(r"^(?:(?:19|20)\d\d\s+)+", "", n)
    if len(n) < 2 or len(n) > 60 or n.lower() in STOP or BAD_END.search(n) or YEAR.fullmatch(n) or n.isdigit():
        return None
    if not re.match(r"[A-Z0-9]", n):
        return None
    # Trailing connector words ("Kleenex de").
    n = re.sub(r"(?:\s+(?:of|the|and|de|n'|&))+$", "", n)
    if n in people:
        return None
    # A person's or team's possessive ("Junior Johnson's", "Hendrick Motorsports' No. 88").
    base = re.sub(r"(?:'s|’s|'|’)(?:\s.*)?$", "", n)
    if not linked and base != n and (base in people or base in surnames or re.search(r"(Racing|Motorsports|Enterprises)$", base) or base.split()[-1] in surnames):
        return None
    if re.search(r"\bNo\.?\s*\d", n) or re.match(r"^\d+-[a-z]", n) or re.search(r"-(?:based|owned|time|year|race)$", n, re.I):
        return None
    words = n.split()
    # "First Last" with a first name drivers and owners use: a person.
    if not linked and len(words) == 2 and words[0] in firstnames and re.fullmatch(r"[A-Z][a-z'-]+", words[1]):
        return None
    if not linked and len(words) == 1 and (n in firstnames or common.get(n.lower(), 0) >= 15):
        return None
    # A bare surname (e.g. "Petty" from a team's name) is not a company.
    if not linked and " " not in n and n in surnames:
        return None
    # Two or three plain capitalised words with no company marks often name a person.
    words = n.split()
    if words[0].lower() in STOP:
        return None
    return n


def candidates(sentence):
    """(name, how) pairs next to a sponsor word; links are resolved to their label."""
    links = {}

    def keep(m):
        target, label = m.group(1).strip(), (m.group(2) or m.group(1)).strip()
        key = f"\u0001{len(links)}\u0002"
        links[key] = (label, target)
        return key

    s = LINK.sub(keep, sentence)
    out = []
    one = rf"(?:\u0001\d+\u0002|{NAME})"
    # "PepsiCo's Mountain Dew": the brand after a company's possessive.
    tok = rf"(?:(?:{one})(?:'s|’s)\s+)?{one}"
    pats = [
        rf"({tok})\s*[-–]\s*sponsored",
        rf"({tok})\s+(?:primary\s+|associate\s+|title\s+|major\s+)?sponsorship",
        rf"sponsored\s+by\s+((?:{tok})(?:\s*(?:,|and|&)\s*(?:{tok}))*)",
        rf"sponsorship\s+(?:from|of|by|with)\s+((?:{tok})(?:\s*(?:,|and)\s*(?:{tok}))*)",
        rf"sponsors?(?:\s+(?:was|were|is|are|included|including|such as|like))?\s*[:,]?\s+((?:{tok})(?:\s*(?:,|and)\s*(?:{tok}))*)",
        rf"(?:primary|associate|title|new|major)\s+sponsor\s+((?:{tok})(?:\s*(?:,|and)\s*(?:{tok}))*)",
        rf"({tok})\s+(?:as|became|was|were|joined as|signed on as|came on as|returned as)\s+(?:the\s+)?(?:team's\s+|car's\s+)?(?:new\s+)?(?:primary\s+|associate\s+|title\s+|main\s+)?sponsors?\b",
        rf"({tok})\s+(?:sponsored|backed)\s+(?:the|his|her|their|a)\b",
        rf"({tok})\s+sponsoring\b",
        rf"({tok})\s+(?:(?:was|were|is|been|be)\s+)?(?:brought\s+in|signed(?:\s+on)?|announced|named|added|came\s+aboard|came\s+on|stepped\s+in|returned)\s+as\s+(?:the\s+|a\s+|an\s+)?(?:team's\s+|car's\s+)?(?:new\s+)?(?:primary\s+|associate\s+|title\s+|main\s+|full-time\s+)?sponsors?\b",
        rf"({tok})(?:,[^,]{{0,40}},)?\s+(?:provided|supplied)\s+(?:the\s+)?(?:primary\s+|full\s+|additional\s+)?sponsorship",
    ]
    for p in pats:
        for m in re.finditer(p, s):
            for part in re.split(r"\s*(?:,|\band\b)\s*", m.group(1)):
                part = part.strip()
                if not part:
                    continue
                # "X's Y": keep the brand Y.
                pm = re.match(r"^(?:\u0001\d+\u0002|.+?)(?:'s|’s)\s+(\u0001\d+\u0002)$", part)
                if pm:
                    part = pm.group(1).strip()
                if part in links:
                    out.append((links[part][0], links[part][1]))
                else:
                    # A bare phrase: drop link markers and anything after one.
                    part = re.split(r"\u0001", part)[0].strip()
                    if part:
                        out.append((part, None))
    return out


def sentences(text):
    """(sentence, section heading) pairs; table rows count as sentences."""
    heading = ""
    for para in re.split(r"\n", text):
        h = re.match(r"^=+\s*(.*?)\s*=+\s*$", para)
        if h:
            heading = h.group(1)
            continue
        for s in re.split(r"(?<=[.!?])\s+(?=[A-Z\[\u0001])", para):
            yield s, heading


def infobox_sponsors(text):
    for m in re.finditer(r"^\s*\|\s*(?:sponsors?|primary_sponsors?|sponsor\d)\s*=\s*(.+)$", text, re.M | re.I):
        yield m.group(1)


found = defaultdict(lambda: {"names": defaultdict(int), "years": [], "sources": [], "articles": set()})
people = set()
docs = []
for f in FILES:
    for title, text in pages(open(f).read()):
        docs.append((title, text))
        # Article titles of drivers, people and teams: never a sponsor name.
        if re.search(r"\{\{\s*Infobox\s+(?:NASCAR driver|racing driver|motorsport|person|sportsperson|racing team|NASCAR team|auto racing team|motorsport team)|birth_date\s*=|\[\[Category:[^\]]*(?:drivers|people|births|teams|owners)\]\]", text, re.I):
            people.add(re.sub(r"\s*\(.*\)$", "", title))
surnames = {p.split()[-1] for p in people if len(p.split()) >= 2}
corpus = " ".join(clean(t) for _, t in docs)
_first = {p.split()[0] for p in people if len(p.split()) >= 2 and re.fullmatch(r"[A-Z][a-z]+", p.split()[0])}
for f, l in re.findall(r"\b([A-Z][a-z]+) ([A-Z][a-z]+(?:-[A-Z][a-z]+)?)\b", corpus):
    if f in _first and f not in {"American", "United", "National", "General", "Team", "Wood"}:
        surnames.add(l)
common = {}
for w in re.findall(r"(?<![A-Za-z])([a-z][a-z'-]+)(?![A-Za-z])", corpus):
    common[w] = common.get(w, 0) + 1
firstnames = {p.split()[0] for p in people if len(p.split()) >= 2 and re.fullmatch(r"[A-Z][a-z]+", p.split()[0])} - {"American", "United", "National", "General", "Team", "Joe", "Wood"}


slugify = lambda n: re.sub(r"^-|-$", "", re.sub(r"[^a-z0-9]+", "-", re.sub(r"['’]", "", n.lower())))
for title, raw in docs:
    text = clean(raw)
    for s, heading in sentences(text):
        if not re.search(r"sponsor|backed", s, re.I):
            continue
        # A series', race's or event's title sponsor is not a car's sponsor.
        if re.search(r"title\s+sponsor|naming\s+rights|race\s+(?:was|is|has\s+been)\s+sponsored|sponsor(?:ed|s)?\s+(?:of\s+)?the\s+(?:race|series|event|cup|championship|award)", s, re.I):
            continue
        years = [int(y) for y in YEAR.findall(LINK.sub(lambda m: m.group(2) or m.group(1), s))] or [int(y) for y in YEAR.findall(heading)]
        years = [y for y in years if 1949 <= y <= 2025]
        if not years:
            continue
        for name, target in candidates(s):
            n = ok(name, people, linked=bool(target))
            if not n or (target and re.sub(r"\s*\(.*\)$", "", target) in people):
                continue
            key = slugify(n)
            if not key:
                continue
            e = found[key]
            e["names"][n] += 1
            e["years"].append(min(years))
            e["articles"].add(title)
            if len(e["sources"]) < 2 and title not in [x[0] for x in e["sources"]]:
                plain = re.sub(r"\s+", " ", LINK.sub(lambda m: m.group(2) or m.group(1), s)).strip()
                e["sources"].append((title, plain[:260] + ("…" if len(plain) > 260 else "")))

out = []
for key, e in found.items():
    name = max(e["names"].items(), key=lambda kv: (kv[1], -len(kv[0])))[0]
    src = "; ".join(f"Wikipedia ({t}): “{q}”" for t, q in e["sources"])
    out.append({"name": name, "industry": None, "firstYear": min(e["years"]), "source": src[:1000], "mentions": sum(e["names"].values()), "articles": len(e["articles"])})
out.sort(key=lambda x: (x["firstYear"], x["name"].lower()))
json.dump(out, open(OUT, "w"), indent=0, ensure_ascii=False)
print(len(out), "sponsors from", len(docs), "articles")
