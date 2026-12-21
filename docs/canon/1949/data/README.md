Research data behind the 1949 package (not archive data; nothing here is
imported, except `archive-bundle-1949.json`). `results-researched.json` holds every 1949 start as researched, with a
`src` map naming the source of each field:
- **W-standings, W-top10, W-teams-table, W-narrative, W-race-article:**
  Wikipedia, read in full.
- **DA:** the DriverAverages race tables (a secondary results database),
  added with decision Q6 (Dec 20, 2026). Shown as **D** in `results.md`.
- **BLOG:** a race-history blog post on the Daytona race (models, prizes).
- **ENC:** *The Stock Car Racing Encyclopedia* (1997).
- **RR-breakdown:** Racing-Reference lap-leader breakdowns, as quoted in
  search summaries.

Fields beyond the original set: `grid` (starting position), `model`,
`prize` and `ledLaps` (laps led, for documentation; the engine is given
lap counts only where a race's counts are complete and approved).
Where a database value disagreed with an earlier source, the earlier value
was kept and the conflict is listed in README §12.

`points-rewritten.json` is the NASCAR Rewritten points calculation from it
under the approved scoring decisions S1–S10: driver and owner (owner + car
number) final standings with confirmed points, possible maximums and
tiebreaks, every entry's points, and each race's lap-leader gaps. It is
produced by the archive's own engine, in memory, by
`scripts/canon-1949-points.ts`, which also records the pole, lap-leader,
most-laps and DQ facts it used. Wikipedia text is CC BY-SA.

`scenarios/` holds the scenario inputs and outputs prepared for decisions
Q1–Q7. Their outputs **predate the decisions**; the decided calculation is
`points-rewritten.json`.

`archive-bundle-1949.json` is the import bundle that was entered in the
archive on December 21, 2026. It is generated from the files above by
`scripts/canon-1949-bundle.py` and entered by `scripts/canon-1949-enter.ts`.
