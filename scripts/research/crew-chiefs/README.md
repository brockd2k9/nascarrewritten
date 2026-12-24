# Researched crew chief list

`src/simulation/data/crew-chiefs.json` names each crew chief once, with his
career years and jobs:

1. `python3 -I ../sponsors/wexport.py OUTDIR` exports the Cup season articles
   (its first two batches are enough here), slowly.
2. `python3 -I build.py OUTDIR/xml` reads the season tables that have a crew
   chief column (1965 and 1978–2025). For 1949–1991 each car's team is found in
   `docs/canon/schedules/YEAR.json` by car number and driver. Seasons a table
   leaves out are joined unless he worked elsewhere in between, and a job that
   ran on past 1991 keeps its real end.
3. `documented.json` holds jobs and career years read by hand from the
   articles about the people and the NASCAR Hall of Fame's pages; it wins over
   the tables. It is the main source before 1978, where gaps are left open.

Jobs begun after 1991 are left out (those seasons are not planned yet) but
count in the career years. When a car had several crew chiefs in a season the
one with the most races is used. `SKIP` in `build.py` lists entries left out
because the article is garbled there or the Hall of Fame contradicts it.

Racing-Reference and driver-database sites that block or disallow automated
access were not used. The universe uses only who they
are and `careerFrom` (from when someone can be hired); the jobs are research.
