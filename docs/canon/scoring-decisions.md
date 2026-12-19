# NASCAR Rewritten Points — Settled Rules and Open Decisions

**Status:** the rules in §1 are the administrator's. Every item in §2 is an
**open question for the administrator**. Where the engine already does
something by default, that behaviour is described so it can be confirmed or
changed. It is **not** a rule until approved. No rule here has been invented.

## 1. Settled by the administrator (December 2026)

| Rule | Value | Engine support |
|---|---|---|
| Finishing points, 1st–10th | 100, 90, 80, 70, 60, 50, 40, 30, 20, 10 | `POSITION_TABLE` |
| 11th and lower | 0 | `beyondTable: 0` |
| Official pole winner | +5 | `POLE_BONUS` |
| Led at least one lap | +1 | `LED_LAP_BONUS` |
| Led the most laps | +1 more (both lap bonuses can be earned) | `MOST_LAPS_LED_BONUS` |
| Points never below zero | yes | new `zeroFloor` setting (see S9 for its meaning) |

The system is saved as the reusable preset `NASCAR_REWRITTEN_POINTS`
(`src/stats/presets.ts`) and is tested in `src/stats/engine.test.ts`
("NASCAR Rewritten points system"). It is **not** in the archive database.
It is created in the admin, as a points system, when the first season is
approved.

**Reusable systems.** Each season has its own driver and owner points
system, and any race can override them. Later eras can therefore use
different systems without touching 1949. The system's rules are stored with
it. Changing a system that published results use requires a reason, and
standings are recalculated.

## 2. Open decisions

Each lists what the engine does today, and the choices.

### S1 — Championship ties
*Today:* the settings default to **most wins, then best-finish countback**
(most 2nds, then most 3rds…). Drivers still level after every tiebreaker
**share the position** (1, 2, 2, 4) and are flagged "tied". Other
tiebreakers available: most top 5s, most top 10s, most poles, most laps led.

*Choose:* the ordered tiebreaker list, and whether a tie that survives every
tiebreaker is shared or settled another way (e.g. the most recent race).
*Why it matters now:* under the new system, 1949 has exact ties at 150
(Mundy, Snowden), 140 (Rexford, Minter, Rice), 101 (Roper, White) and more
(see `1949/points.md`).

### S2 — A tie for most laps led
*Today:* **every tied leader receives the bonus.**
*Choose:* (a) all tied leaders receive it; (b) nobody receives it; (c) a
tiebreak, such as the best finisher among them.

### S3 — Disqualification and bonus points
*Today:* a disqualified car scores **0 including all bonuses**, unless the
system says DQ'd cars keep their classified points, in which case they keep
**everything**. There is no middle setting.
*Choose:* (a) DQ forfeits everything; (b) DQ keeps the pole bonus (earned
before the race) but loses finishing and lap points; (c) DQ keeps lap-leading
bonuses for laps actually led; (d) other. Options (b) and (c) need a small
engine change.
*Also choose:* does the DQ'd car's lap-leading count when deciding who "led
the most laps"? *Today:* laps led stay in the record and count for that
bonus.
*1949 case:* Glenn Dunaway at Charlotte — the pole was Bob Flock's, and the
most laps led were Bill Blair's, so (a)–(c) only change whether Dunaway gets
+1 for leading.

### S4 — Pole points when the pole winner does not start
*Today:* points are only paid to **starters**, so a pole winner who doesn't
start gets nothing.
*Choose:* (a) no start, no pole points; (b) the pole points are paid anyway;
(c) the pole bonus passes to the car that starts first.
*Related:* when a race's official pole is not recorded, the engine treats
the car that qualified 1st as the pole winner. This also needs confirming:
(a) qualified 1st = pole; (b) pole points only when the pole is officially
recorded.

### S5 — Shortened races
*Today:* a race stopped early **counts as complete**, with full points to
the official finishing order. Lap bonuses count the laps run.
*Choose:* (a) full points whenever the race is made official; (b) a minimum
distance (e.g. half) before it counts, with no points below it; (c) points
scaled by the distance run. Options (b) and (c) need a small engine change
(the engine already supports a different points table by distance band, so
(c) can be done partly through configuration).
*Also:* what makes a shortened race official, and the winner the leader at
the stop, or at the last completed lap?

### S6 — Owners' championship scoring
*Today:* owner points use the **owner points system** if the season has
one, otherwise the drivers' system — i.e. the same 100…10 + bonuses.
*Choose:* (a) the same system as the drivers; (b) a separate owner system;
(c) no owners' championship in some eras (1949 historically had an owners'
title: Raymond Parks).

### S7 — Owners with more than one car
*Today:* the owners' championship is scored **per car number** ("Parks #22"
and "Parks #14" are separate entries).
*Choose:* (a) per car number (as today); (b) the owner's cars combined;
(c) the owner's best-placed car in each race only. Options (b) and (c) need an
engine change.
*1949 case:* Parks ran #22 (Byron) and #14 (Bob Flock once, Roy Hall once),
and Frank Christian ran #7, #71 and #41.

### S8 — Are owner points independent of driver points?
*Today:* yes. Owner points follow the **car**, driver points follow the
**driver**. When a driver changes owners, each owner keeps the points
earned in their car. A relief driver's points go to whoever the result
credits.
*Choose:* confirm (a) independent, or (b) another rule. Related: who gets
the points when a relief driver finishes the race?

### S9 — What "points cannot go below zero" means
Points from races are never negative, so this only matters for **penalties**
(points adjustments). Two readings, both built as settings:
- **RUNNING** — a penalty stops at zero. A driver on 10 points who loses 50
  has 0, and later points count from 0. *The preset uses this reading until
  you choose.*
- **FINAL** — the penalty counts in full (the true total is −40) but the
  total is never *shown* below zero. Later points first pay off the deficit:
  after a 100-point win the driver shows 60.

Also: are penalties issued in whole points only? *Today:* adjustments are
whole points, which suits this system.

### S10 — Unknown lap-leading data
Most 1949 races don't document every driver who led a lap.
*Today:* the engine will not guess. A car whose bonus depends on unknown
laps led has its points marked **unknown**, and the standings report it.
*Choose:* (a) keep points unknown until documented; (b) award the +1 only
for documented leaders and record the rest as "laps led not documented"
(the archive would state that, so nothing is invented). Option (b) needs a
per-race "lap leaders complete / incomplete" flag the engine already
partly has.
