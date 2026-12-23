# Researched crew chief list

`src/simulation/data/crew-chiefs-researched.json` is built from Wikipedia:

1. `python3 -I ../sponsors/wexport.py OUTDIR` exports the Cup season articles
   (its first two batches are enough here), slowly.
2. `python3 -I build.py OUTDIR/xml` reads the "Teams and drivers" tables that
   have a crew chief column (1965 and 1978–1991), finds each car's team in
   `docs/canon/schedules/YEAR.json` by car number and driver, joins consecutive
   seasons, and adds `early.json`.

`early.json` holds the pairings before 1978, read by hand from the articles
about the people. Wikipedia names few crew chiefs for those years; the gaps
are left open. When a car had several crew chiefs in a season the one with the
most races is used. `SKIP` in `build.py` lists the entries left out because the
article is garbled there.

Racing-Reference and driver-database sites that block or disallow automated
access were not used. Every entry is imported as PROPOSED for the owner to check.
