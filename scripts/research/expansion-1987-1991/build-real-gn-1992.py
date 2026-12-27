"""
Add the real 1992 second-division season to real-busch-grand-national.json
(research only: real-life history, not canon), in the form of 1987-1991:
{url, races: [{title, date, track, topTen}], standingsOrder}.

  python3 -I scripts/research/expansion-1987-1991/build-real-gn-1992.py <wikitext-file>

The wikitext is that of the Wikipedia article "1992 NASCAR Busch Series"
(https://en.wikipedia.org/w/index.php?title=1992_NASCAR_Busch_Series&action=raw),
retrieved 2026-12-27. It is parsed as text; nothing in it is executed.
"""
import json
import os
import re
import sys

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "..", "docs", "canon", "expansion-1987-1991", "real-busch-grand-national.json")


def link(s):
    m = re.match(r"\[\[([^|\]]+)(?:\|([^\]]+))?\]\]", s.strip())
    return (m.group(2) or m.group(1)).strip() if m else s.strip()


def main():
    text = open(sys.argv[1], encoding="utf-8").read()
    body, table = text.split("==Full Drivers' Championship==", 1)
    races = []
    for sec in re.split(r"\n=== ", body.split("==Races==", 1)[1])[1:]:
        title = sec.split(" ===", 1)[0].strip()
        m = re.search(r"was held (\w+ \d+) at (\[\[[^\]]+\]\])", sec)
        top = [f"#{n}-{link(d)}" for n, d in re.findall(r"^# #(\w+) - (\[\[[^\]]+\]\])", sec, flags=re.M)]
        races.append({"title": title, "date": m.group(1), "track": link(m.group(2)), "topTen": top})
    order = []
    for pos, drv in re.findall(r"^! (\d+)\n\|align=\"left\"\| (\[\[[^\]]+\]\])", table, flags=re.M):
        order.append(link(drv))
    data = json.load(open(OUT))
    data["seasons"]["1992"] = {"url": "https://en.wikipedia.org/wiki/1992_NASCAR_Busch_Series", "races": races, "standingsOrder": order}
    data["source"] = data["source"].replace("retrieved 2026-12-26)", "retrieved 2026-12-26; 1992 retrieved 2026-12-27)")
    json.dump(data, open(OUT, "w"), indent=1, ensure_ascii=False)
    print(len(races), "races;", len(order), "drivers in the standings;", order[:3])


if __name__ == "__main__":
    main()
