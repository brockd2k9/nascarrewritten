"""Polite Wikipedia fetch through Special:Export (many pages per request).

Usage: python3 -I wexport.py OUTDIR
1. Exports the Cup season articles 1949-2025 and "List of NASCAR teams".
2. Collects the team and driver articles they link from their team tables / lists.
3. Exports those in batches of 40.
Each batch is saved as OUTDIR/xml/NNNN.xml. Resumable.
"""
import html, json, os, re, sys, time, urllib.parse, urllib.request

OUT = sys.argv[1]
os.makedirs(os.path.join(OUT, "xml"), exist_ok=True)
UA = "nascar-archive-research/1.0 (personal history project; low volume)"
GAP = 20.0
last = [0.0]


def export(titles):
    body = urllib.parse.urlencode({"pages": "\n".join(titles), "curonly": "1", "wpDownload": "0"}).encode()
    wait = 60
    for _ in range(10):
        delay = GAP - (time.time() - last[0])
        if delay > 0:
            time.sleep(delay)
        last[0] = time.time()
        try:
            req = urllib.request.Request("https://en.wikipedia.org/w/index.php?title=Special:Export", data=body, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read().decode("utf-8")
        except Exception as e:
            print(f"retry in {wait}s: {e}", flush=True)
            time.sleep(wait)
            wait = min(wait * 2, 900)
    raise SystemExit("giving up")


def pages(xml):
    out = {}
    for m in re.finditer(r"<page>.*?<title>(.*?)</title>.*?<text[^>]*>(.*?)</text>.*?</page>", xml, re.S):
        out[html.unescape(m.group(1))] = html.unescape(m.group(2))
    return out


def batch(n, titles):
    path = os.path.join(OUT, "xml", f"{n:04d}.xml")
    if not os.path.exists(path):
        xml = export(titles)
        open(path, "w").write(xml)
        print(f"batch {n}: {len(pages(xml))}/{len(titles)}", flush=True)
    return pages(open(path).read())


def series(y):
    return ("NASCAR Grand National Series" if y <= 1970 else "NASCAR Winston Cup Series" if y <= 2003 else "NASCAR Nextel Cup Series" if y <= 2007 else "NASCAR Sprint Cup Series" if y <= 2016 else "Monster Energy NASCAR Cup Series" if y <= 2019 else "NASCAR Cup Series")


seed = [f"{y} {series(y)}" for y in range(1949, 2026)] + ["List of NASCAR teams"]
got = {}
for i in range(0, len(seed), 40):
    got.update(batch(i // 40, seed[i:i + 40]))

# Linked articles: from the season articles' team tables and the list of teams.
link = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")
skip = re.compile(r"^(File|Image|Category|Template|Wikipedia|Help|List of|\d{4} )|Speedway|Raceway|Motor Speedway|International|Chevrolet|Ford|Dodge|Pontiac|Toyota|Buick|Oldsmobile|Mercury|Plymouth|Chrysler|Hudson|Nash|NASCAR", re.I)
linked = set()
for title, text in got.items():
    part = text
    if title != "List of NASCAR teams":
        m = re.search(r"==\s*Teams and drivers\s*==(.*?)(\n==[^=]|\Z)", text, re.S)
        part = m.group(1) if m else ""
    for l in link.findall(part):
        l = l.strip()
        if l and not skip.search(l):
            linked.add(l[0].upper() + l[1:])
linked = sorted(linked - set(got))
json.dump(linked, open(os.path.join(OUT, "linked.json"), "w"))
print("linked", len(linked), flush=True)
base = (len(seed) + 39) // 40
for i in range(0, len(linked), 40):
    batch(base + i // 40, linked[i:i + 40])
print("done", flush=True)
