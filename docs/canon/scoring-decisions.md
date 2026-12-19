# NASCAR Rewritten Points — Settled Rules and Scoring Decisions

**Status:** every rule here is the administrator's. §1 is the points system
itself; §2 records scoring decisions S1–S10, **approved by the administrator
on December 19, 2026** (S7 and S10 with clarifications, quoted below), and
how each is implemented. No rule here has been invented.

## 1. Settled by the administrator (December 2026)

| Rule | Value | Engine support |
|---|---|---|
| Finishing points, 1st–10th | 100, 90, 80, 70, 60, 50, 40, 30, 20, 10 | `POSITION_TABLE` |
| 11th and lower | 0 | `beyondTable: 0` |
| Official pole winner | +5 | `POLE_BONUS` |
| Led at least one lap | +1 | `LED_LAP_BONUS` |
| Led the most laps | +1 more (both lap bonuses can be earned) | `MOST_LAPS_LED_BONUS` |
| Points never below zero | yes, as penalties happen (S9) | `zeroFloor: RUNNING` |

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

## 2. Scoring decisions S1–S10 (approved December 19, 2026)

All ten are implemented in the reusable engine (`src/stats/`) and in the
preset `NASCAR_REWRITTEN_POINTS`. Each decision has its own test in
`src/stats/engine.test.ts` ("approved scoring decisions S1–S10"); the
title-tie continuity rule is tested in `src/canon/canon.test.ts`.

### S1 — Championship ties — APPROVED
- Tiebreakers, in order: **most wins**, then **best-finish countback** (most
  2nds, then 3rds, …), then **most poles**. Laps led is not a tiebreaker.
- A tie below 1st that survives all three is **shared** (positions 13, 13, 15).
- **The title is never shared.** A tie for 1st that survives all three is
  flagged "Championship tied after all tiebreakers — administrator ruling
  required"; no championship is credited to anyone, the public season page
  says the title awaits a ruling, and the continuity rule `TITLE_TIED`
  (error) blocks the season's approval until the administrator rules.
- *Implementation:* preset `tiebreakers`; `TITLE_TIE` in `standings.ts`;
  `applyChampionships` in `engine.ts`; `TITLE_TIED` in `canon/continuity.ts`
  (checks both the driver and the owner championship).

### S2 — A tie for most laps led — APPROVED
Every driver tied for the most laps led receives the +1.

### S3 — Disqualification — APPROVED
- A disqualified car forfeits everything, including bonuses
  (`disqualifiedEarnPoints: false`).
- Its laps stay in the record and count when deciding who led the most: if
  the disqualified car led the most, nobody receives that bonus.

### S4 — The pole bonus — APPROVED
- The +5 goes only to an **officially recorded** pole **won in qualifying**.
- The pole is **never inferred** from qualifying position 1. An unrecorded
  pole pays nobody; the race is flagged `POLE_NOT_RECORDED`, and the car that
  qualified 1st (if known) shows the +5 as *possible* only.
- A pole set by points, by draw or otherwise is recorded (race field "How the
  pole was decided") but earns nothing.
- A pole winner who does not start receives nothing, and the bonus is **not
  passed on**.

### S5 — Shortened races — APPROVED
- A race is official once **half its scheduled distance** is complete
  (laps, or miles when laps are not known); it then pays **full** points.
- The winner is the leader at the last completed lap (the recorded 1st place).
- Stopped before halfway: **no points**; the race result is still recorded.
- Shortened with no recorded distance: points are **unknown**, not guessed.
- *Implementation:* rules setting `minimumDistanceForPoints` (preset 0.5);
  `reachedMinimumDistance` in `engine.ts`.

### S6 — Owners' championship — APPROVED
Owners use the same points system as drivers.

### S7 — Owners with more than one car — APPROVED (clarified)
> "Score each individual car entry separately, identified by the combination
> of owner and car number. Do not combine multiple cars under one owner. Do
> not accidentally combine different owners who use the same car number."

The owners' championship is keyed by `team + car number`
(`ownerKey(teamId, carNumber)`). Tests cover one owner with two numbers and
two owners with the same number.

### S8 — Driver and owner points — APPROVED
Driver points go to the starting driver credited with the result (relief
drivers take no points). Owner points stay with the car entry.

### S9 — "Never below zero" — APPROVED: RUNNING
Penalties reduce the running total but cannot take it below zero; later
points accumulate from zero (`zeroFloor: RUNNING`).

### S10 — Unknown lap-leading data — APPROVED (clarified)
> "Award the +1 lap-led bonus whenever a driver is documented as having led
> at least one lap, even if the exact number of laps is unknown. Award the
> additional +1 most-laps-led bonus only when the most-laps-led driver can be
> established from the available records. If the most-laps-led driver cannot
> be established, award nobody that bonus. Mark the race's lap-leader
> information incomplete. Show the possible maximum points in the admin
> without treating unknown points as confirmed. Never interpret missing
> lap-leader information as zero."

How the archive records it:
- **Entry: "Led a lap?"** — Yes / No / blank (not documented), for when the
  lap count is unknown. A lap count, when known, decides it.
- **Race: "Led the most laps (documented)"** — names the most-laps leader
  when a source establishes it but the lap counts are incomplete. It is
  checked against any lap counts (`MOST_LED_CONFLICT`).
- **Race: "Every lap leader is recorded"** — only then does an unmarked car
  count as not having led.

How it is scored:
- Documented leader → +1, confirmed. Documented non-leader → 0.
  Not documented → 0 confirmed, **+1 possible**.
- Most laps led established (documented, or the known counts prove it) →
  +1 to that driver. Not established → **nobody** receives it; every car that
  could have led the most shows +1 possible; the race shows the warning
  `MOST_LED_UNKNOWN` and the lap-leader gap "Most-laps leader cannot be
  established".
- Every entry, standings row and race preview carries **confirmed points**
  and a **possible maximum**. Only confirmed points count, rank and decide
  titles. The admin results grid shows `confirmed (≤max)`; the admin season
  page shows the possible maximum beside each total.
