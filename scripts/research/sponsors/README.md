# Researched sponsor list

`src/simulation/data/sponsors-researched.json` is built from Wikipedia:

1. `python3 -I wexport.py OUTDIR` exports the Cup season articles (1949–2025),
   "List of NASCAR teams", and the team and driver articles those link to,
   through Special:Export, slowly (one request every 20 seconds).
2. `python3 -I extract_sponsors.py out.json OUTDIR/xml/*.xml` finds companies
   named next to a sponsor word ("sponsored by X", "X sponsorship",
   "the X-sponsored car", "sponsor X", infobox sponsor fields) in a sentence or
   section that gives a year, and keeps the earliest year and up to two of the
   sentences as the source.
3. `python3 -I finish.py out.json src/simulation/data/sponsors-researched.json`
   writes the app's list.

Racing-Reference and Jayski block automated access, and The Third Turn and
Driver Averages disallow it in robots.txt, so they were not used. The list is
what Wikipedia's articles name; it is not every sponsor there has been.
Every entry is imported as PROPOSED for the owner to check.
