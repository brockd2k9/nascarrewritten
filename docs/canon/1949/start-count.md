# 1949 start-count reconciliation

**Status:** investigated December 21, 2026. **210 is correct. 233 was an
error in the documentation.** No archive record was changed by this
investigation. Two corrections to entry *statuses* (P-1, P-2), one
importer change (P-3) and one owner-name correction (P-4) were found and
are **proposed for approval** (§5, §6). None changes a start, a finishing
position, a point or a championship.

## 1. Result

| Measure | Count | Where |
|---|---|---|
| Classified starters, Wikipedia season standings table [S] | **210** (113 drivers) | 33 + 28 + 28 + 45 + 16 + 15 + 23 + 22 |
| Rows in `data/results-researched.json` | **210** | same split |
| Entries in `data/archive-bundle-1949.json` | **210** | same split |
| `RaceEntry` rows in the archive | **210** | same split |
| Archive starts (`EntryStat.isStart`) | **210** | same split |
| Non-starters, DNQs, withdrawals, DNS | **0 documented** | none in any source |
| Figure "233 starts" | **wrong** | `README.md` (2 rows), `research-final.md` §7 |

The 23-start difference does not come from any record. No source lists
233 cars, 23 extra entries, or any non-starter.

## 2. Each race, checked against every source

| Rd | Race | Standings table [S] | Narrative / race article [N, A] | Research rows | Archive entries | Archive starts |
|---|---|---|---|---|---|---|
| 1 | Charlotte | 33 | 33 started (race article; approval package source 1) | 33 | 33 | 33 |
| 2 | Daytona | 28 | "21 of the 28 starters running at the finish" [N] | 28 | 28 | 28 |
| 3 | Occoneechee | 28 | — | 28 | 28 | 28 |
| 4 | Langhorne | 45 | "Forty-five … went to the starting post, the most cars to start a race in the 1949 season" [N] | 45 | 45 | 45 |
| 5 | Hamburg | 16 | "the field of sixteen cars" [N] | 16 | 16 | 16 |
| 6 | Martinsville | 15 | — | 15 | 15 | 15 |
| 7 | Heidelberg | 23 | "the 23 car field" [N] | 23 | 23 | 23 |
| 8 | N. Wilkesboro | 22 | 22 (race article, complete table) [A] | 22 | 22 | 22 |
| | **Total** | **210** | | **210** | **210** | **210** |

The standings table was counted again on Dec 21 from the page source (one
column per race; a cell with a position is a start). Its legend has no code
for DNQ, withdrawn or did not start, and no cell uses one.

## 3. Entries, starters and other statuses

- **Entries = starters = 210.** The sources list only cars that took the
  start. No entry list, qualifying sheet or DNQ list for any 1949 race was
  found. Whether any car entered and failed to start is **unknown [U]**;
  it is not documented as zero, and nothing is invented to fill it.
- **Disqualified:** 1 (Glenn Dunaway, Charlotte). A start and a DQ
  (ARCHITECTURE §6.2).
- **Relief drivers:** Heidelberg — Al Bonnell relieved Don Rogalla [N].
  Credit stays with the starter; it is not a second start. Charlotte —
  whether Bob Flock relieved Sara Christian is unconfirmed (§12 #28).
- **Archive rule** (`src/stats/race.ts`): a start is FINISHED, DNF, STARTED
  or DISQUALIFIED, or UNKNOWN with a position. DNQ, WITHDRAWN and
  DID_NOT_START are never starts. All 210 archive entries are starts under
  this rule.

## 4. Where 233 came from

- "233 starts" first appears in commit `593c7d3` (Dec 19, the first 1949
  approval package), in the "what is complete" table. The data file in that
  same commit already held 210 rows (`git show
  593c7d3:docs/canon/1949/data/results-researched.json`).
- So 233 was never a count of the data. It was a wrong figure typed into the
  table, and it was copied into `research-final.md` §7 and the car-number
  row ("about 75 of 233" missing). No source supports it.
- **Corrected** in the documentation (Dec 21): 210 starts; car numbers
  known for 149 of 210, missing 61.
- Nothing used 233 in a calculation. Points, standings and the archive were
  built from the rows, which were always 210.

## 5. Discrepancies found while checking (proposed — not applied)

The check found that the archive shows more cars **running at the finish**
than the sources support.

### P-1. Unknown status stored as "Running"

- **What the archive says:** 188 entries FINISHED, status "Running".
- **What is documented:** 36 entries are documented as running (race article, secondary database or race table).
  For **152** entries the research has **no status**. The importer treats a
  classified finish without a status as FINISHED / "Running"
  (`src/import/apply.ts:786`).
- **Evidence it is wrong:** Daytona, "21 of the 28 starters running at the
  finish" [N]; the archive shows 26 running. Langhorne: five cars are
  documented out of the race (P-2); the archive shows all 45 running.
- **Proposed correction:** set those 152 entries (144 if P-2 is also approved) to **STARTED** (took the
  start; status not documented) and clear the "Running" text.
- **Effect, tested on the test database** (full re-entry, change, full
  statistics rebuild, then compared with production):
  - all 1,082 standings rows identical: positions, points, possible points,
    starts, wins, top 5, top 10, DNFs;
  - the only statistic that changes is "DNF status unknown", 0 → 152
    driver starts, which is the truth;
  - the public results show no status for those cars instead of "Running".
- **Per race:** Charlotte 16, Daytona 15 (13 with P-2), Occoneechee 25
  (24 with P-2), Langhorne 45 (40 with P-2), Hamburg 10, Martinsville 8, Heidelberg 17,
  North Wilkesboro 16.

### P-2. Eight documented retirements recorded as finishes

All from the Wikipedia season page's race narratives [N], a source already in
the approved package. The research left these statuses blank.

| Race | Fin | Driver | Proposed | Source text |
|---|---|---|---|---|
| Daytona | 25 | Curtis Turner | DNF, cause not documented | "Pre-race favorites Curtis Turner, Bob Flock and Glenn Dunaway all failed to make it to the finish." |
| Daytona | 28 | Glenn Dunaway | DNF, cause not documented | same |
| Occoneechee | 7 | Tim Flock | DNF, "Broken right-front spindle (ten laps to go)" | "a broken right-front spindle sent his Oldsmobile to the sidelines with ten laps to go. The younger Flock got credit for seventh" |
| Langhorne | 45 | Fonty Flock | DNF, "Engine (after three laps)" | "the engine in his Buick blew after three laps" |
| Langhorne | 31 | Tim Flock | DNF, "Lost a wheel" | "sidelined by a lost wheel" |
| Langhorne | 33 | Pepper Cunningham | DNF, "Accident" | "Accidents took out Pepper Cunningham, Walter Minx and Chick DiNatale." |
| Langhorne | 37 | Chick DiNatale | DNF, "Accident" | same |
| Langhorne | 43 | Walter Minx | DNF, "Accident" | same |

- Bob Flock's Daytona retirement is already recorded (Shocks).
- Laps completed are **not** inferred (Fonty Flock's "three laps" is the
  narrative's wording, kept in the status text only).
- **Effect, tested on the test database** (P-1 and P-2 together, full
  statistics rebuild): the 1,082 standings rows differ from production only
  in the DNF column, in 60 rows (round-by-round lines of the drivers above
  and of owner cars Buddy Elliott #90, Curtis Turner #41 and Glenn Dunaway
  #35; Tim Flock +2). **No point, position, start, win or title changes.**
- Daytona after P-1 and P-2: 11 running, 4 DNF, 13 unknown — consistent
  with "21 of 28 running" (10 of the 13 must have been running; which ones
  is not documented).

### P-3. Importer default (workflow change)

- **Proposed:** a classified finish imported without a status becomes
  STARTED (status unknown), not FINISHED / "Running". This prevents the P-1
  problem in later seasons. It changes `src/import/apply.ts` and the
  import documentation.

## 6. Found during storyline entry (proposed — not applied)

### P-4. Owner record spelled "Glimer Goode"

- **What the archive says:** the owner team of Lee Petty's Charlotte #38
  Buick is named "Glimer Goode".
- **What was approved:** the owner was narrowed to **Gilmer Goode** [P]
  (README §12 #11; `research-final.md` conflict 11, Wikipedia race
  article). "Glimer" is the spelling in one table; the results file
  carried that spelling into the owner field, and the bundle used it.
- **Proposed correction:** rename the team to "Gilmer Goode" (slug
  `gilmer-goode`) and keep "Glimer Goode" in its notes as the variant
  spelling. The Petty Enterprises conflict [C] is untouched.
- **Effect:** a name and URL only; no result, point or standing changes.

### How they would be applied, if approved

One audited change set through the archive's correction path (each entry
edit recorded with this document as the reason), then a statistics rebuild
and `stats:verify`. The research files (`results-researched.json`,
`results.md`) would get the P-2 statuses with source **N**, and the bundle
would be regenerated so a re-entry reproduces the archive.
