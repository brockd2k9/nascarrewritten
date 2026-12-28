# Real-life reference figures

`real-life-cup-1949-1992.csv` holds the real Cup Series seasons from 1949 to 1992,
one row per driver and season, plus one career row per driver (the seasons added up).
It is the import file for Admin → Real-Life Reference Data, in the columns that page takes.

- **Source:** DriverAverages.com season standings (`nascar/year.php?yr_id=YEAR`), retrieved
  December 27, 2026: final position, points, starts, wins, top fives, top tens, poles and
  laps led, as the source gives them. A season's champion has championships = 1.
- **Not in the source:** DNFs stay blank (shown as "Historical data unavailable").
- **Careers** cover 1949–1992 only. A real career that went on after 1992 is not complete there,
  and the row's note says so.
- **Confidence:** single source.
- **Built by** `scripts/research/real-life/build-cup-real-life.py`.

`scripts/real-life-enter.ts --commit` runs on every production deploy. It imports and approves this file
and the Grand National files in `docs/canon/expansion-1987-1991/`, once each, through the same preview
and approval as the admin page. A file that an administrator rejected stays rejected. It also matches lines
to drivers who entered the archive after the import.

These figures are a reference only. They appear beside the archive's own figures on `/compare/real-life`,
are never results and never change the archive (rules 5, 6 and 15).
