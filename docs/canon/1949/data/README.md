Research data behind the 1949 package (not archive data; nothing here is
imported). `results-researched.json` holds every 1949 start as researched, with a
`src` map naming the source of each field (W-standings, W-top10,
W-teams-table, W-narrative, W-race-article: all Wikipedia, read in full).
`points-rewritten.json` is the NASCAR Rewritten points calculation from it
under the approved scoring decisions S1–S10: driver and owner (owner + car
number) final standings with confirmed points, possible maximums and
tiebreaks, every entry's points, and each race's lap-leader gaps. It is
produced by the archive's own engine, in memory, by
`scripts/canon-1949-points.ts`, which also records the pole, lap-leader,
most-laps and DQ facts it used. Wikipedia text is CC BY-SA.
