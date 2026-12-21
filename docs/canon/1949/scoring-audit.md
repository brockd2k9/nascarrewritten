# 1949 — Championship scoring audit

**Status: 1949 canon and championship outcomes approved by the
administrator, December 20, 2026. Entered and published in the archive on
December 21, 2026; the archive's standings equal these. Not approved as
complete and not locked.**

This audit adds no new facts. Every figure comes from the approved inputs
(`research-final.md` §16) and the engine's output
([`data/points-rewritten.json`](data/points-rewritten.json)). The script
that built these tables checked each race total and possible maximum
against the engine; all of them match.

**Contents**
1. Lap-leader records: which races are complete
2. Race-by-race scoring for the championship contenders
3. How each title was decided

---

## 1. Lap-leader records

A race's lap-leader record is **complete** when the documented leaders
account for every lap. Only then is every other starter scored as not
having led, and only then can most laps led be established (S10).

### Six races with complete lap-leader records

| Race | Laps | Documented leaders (laps led) | Most laps led (+1) | Sources and labels | Basis |
|---|---|---|---|---|---|
| 1 Charlotte | 197 by the winner | Bob Flock 1–5 (5) · Bill Blair 6–150 (145) · Jim Roper 151–197 (47) · Glenn Dunaway (crossed the line first) | Bill Blair [F] | Racing-Reference breakdown (search summary); DriverAverages [D]; Wikipedia | Q3, approved Dec 20, 2026. Dunaway's +1 is forfeited by his disqualification (S3) |
| 2 Daytona | 40 | Gober Sosebee (34) · Red Byron (6) | Gober Sosebee [F] | Wikipedia; DriverAverages [D] | complete before Q1–Q7 |
| 3 Occoneechee | 200 | Bob Flock 1–200 (200) | Bob Flock [F] | Racing-Reference breakdown (search summary); Wikipedia | Q3, approved Dec 20, 2026 |
| 5 Hamburg | 200 | Glenn Dunaway 1–134 (134) · Jack White 135–200 (66) | Glenn Dunaway [F] | Racing-Reference breakdown (search summary); Encyclopedia (White 66); DriverAverages [D]; Wikipedia | Q3, approved Dec 20, 2026 |
| 6 Martinsville | 200 | Curtis Turner (18) · Fonty Flock (85) · Red Byron (97) | Red Byron [F] | Wikipedia; DriverAverages [D] | complete before Q1–Q7 |
| 8 N. Wilkesboro | 200 | Bill Blair (180) · Bob Flock (20) | Bill Blair [F] | Wikipedia race article (laps led for all 22 starters) | complete before Q1–Q7 |

In these six races, **no starter has an open lap-leader bonus.**

### Two races with incomplete lap-leader records

| Race | Documented leaders (+1 each) | Not established | Effect on scoring | Conflict |
|---|---|---|---|---|
| 4 Langhorne | Bob Flock · Curtis Turner | the other leaders and their laps; **the most-laps leader** | No most-laps bonus is awarded (Q2). Every other starter shows a possible +1 for leading, and every starter a possible +1 for most laps; neither is counted | README §12 #1 (most laps: Turner vs Sosebee) and #27 (did Byron lead laps 1–15?) — **open** |
| 7 Heidelberg | Lee Petty (196) | who led the other 4 laps | Petty keeps his +1 lap-led and +1 most laps [F]. **Al Bonnell receives no +1** (Q3). Other starters show a possible +1 only | README §12 #26 (Bonnell: 4 laps per DriverAverages [D], 0 per the Encyclopedia) — **open** |

Possible bonuses are shown in `points.md` as `(≤n)` and are never counted.

---

## 2. Race-by-race scoring

Columns:
- **Finish pts:** 100-90-80-70-60-50-40-30-20-10 for 1st–10th, 0 below.
- **Pole:** +5 for a documented pole won in qualifying (S4). No qualifying
  pole is recorded at Occoneechee or Hamburg (Q5).
- **Led a lap / Most laps:** +1 each, only where documented (S10).
- **Open (possible):** bonuses that could still be owed if a source were
  found. Shown, not counted.

Races a driver or car did not start are left out.

### Drivers (top three)

#### Red Byron

| Race | Car | Finish | Finish pts | Pole | Led a lap | Most laps | Race total | Open (possible) |
|---|---|---|---|---|---|---|---|---|
| 1 Charlotte | #22 | 3 | 80 | — | — | — | **80** | — |
| 2 Daytona | #22 | 1 | 100 | — | 1 | — | **101** | — |
| 3 Occoneechee | #22 | 22 | 0 | — | — | — | **0** | — |
| 4 Langhorne | #22 | 3 | 80 | 5 | — | — | **85** | +2 |
| 6 Martinsville | #22 | 1 | 100 | — | 1 | 1 | **102** | — |
| 8 N. Wilkesboro | #22 | 16 | 0 | — | — | — | **0** | — |
| **Total** | | | **360** | **5** | **2** | **1** | **368** | max **370** |

#### Lee Petty

| Race | Car | Finish | Finish pts | Pole | Led a lap | Most laps | Race total | Open (possible) |
|---|---|---|---|---|---|---|---|---|
| 1 Charlotte | #38 | 17 | 0 | — | — | — | **0** | — |
| 3 Occoneechee | #42 | 9 | 20 | — | — | — | **20** | — |
| 4 Langhorne | #42 | 7 | 40 | — | — | — | **40** | +2 |
| 6 Martinsville | #42 | 2 | 90 | — | — | — | **90** | — |
| 7 Heidelberg | #42 | 1 | 100 | — | 1 | 1 | **102** | — |
| 8 N. Wilkesboro | #42 | 2 | 90 | — | — | — | **90** | — |
| **Total** | | | **340** | **0** | **1** | **1** | **342** | max **344** |

#### Bob Flock

| Race | Car | Finish | Finish pts | Pole | Led a lap | Most laps | Race total | Open (possible) |
|---|---|---|---|---|---|---|---|---|
| 1 Charlotte | #7 | 32 | 0 | 5 | 1 | — | **6** | — |
| 2 Daytona | #14 | 22 | 0 | — | — | — | **0** | — |
| 3 Occoneechee | #7 | 1 | 100 | — | 1 | 1 | **102** | — |
| 4 Langhorne | #7 | 2 | 90 | — | 1 | — | **91** | +1 |
| 6 Martinsville | #7 | 14 | 0 | — | — | — | **0** | — |
| 8 N. Wilkesboro | #7 | 1 | 100 | — | 1 | — | **101** | — |
| **Total** | | | **290** | **5** | **4** | **1** | **300** | max **301** |


### Owners (top three; each owner + car number is one entry, S6–S8)

#### Raymond Parks #22

| Race | Car | Finish | Finish pts | Pole | Led a lap | Most laps | Race total | Open (possible) |
|---|---|---|---|---|---|---|---|---|
| 1 Charlotte | #22 (Red Byron) | 3 | 80 | — | — | — | **80** | — |
| 2 Daytona | #22 (Red Byron) | 1 | 100 | — | 1 | — | **101** | — |
| 3 Occoneechee | #22 (Red Byron) | 22 | 0 | — | — | — | **0** | — |
| 4 Langhorne | #22 (Red Byron) | 3 | 80 | 5 | — | — | **85** | +2 |
| 6 Martinsville | #22 (Red Byron) | 1 | 100 | — | 1 | 1 | **102** | — |
| 8 N. Wilkesboro | #22 (Red Byron) | 16 | 0 | — | — | — | **0** | — |
| **Total** | | | **360** | **5** | **2** | **1** | **368** | max **370** |

#### Frank Christian #7

| Race | Car | Finish | Finish pts | Pole | Led a lap | Most laps | Race total | Open (possible) |
|---|---|---|---|---|---|---|---|---|
| 2 Daytona | #7 (Joe Littlejohn) | 4 | 70 | — | — | — | **70** | — |
| 3 Occoneechee | #7 (Bob Flock) | 1 | 100 | — | 1 | 1 | **102** | — |
| 4 Langhorne | #7 (Bob Flock) | 2 | 90 | — | 1 | — | **91** | +1 |
| 6 Martinsville | #7 (Bob Flock) | 14 | 0 | — | — | — | **0** | — |
| 8 N. Wilkesboro | #7 (Bob Flock) | 1 | 100 | — | 1 | — | **101** | — |
| **Total** | | | **360** | **0** | **3** | **1** | **364** | max **365** |

#### Petty Enterprises #42

| Race | Car | Finish | Finish pts | Pole | Led a lap | Most laps | Race total | Open (possible) |
|---|---|---|---|---|---|---|---|---|
| 3 Occoneechee | #42 (Lee Petty) | 9 | 20 | — | — | — | **20** | — |
| 4 Langhorne | #42 (Lee Petty) | 7 | 40 | — | — | — | **40** | +2 |
| 6 Martinsville | #42 (Lee Petty) | 2 | 90 | — | — | — | **90** | — |
| 7 Heidelberg | #42 (Lee Petty) | 1 | 100 | — | 1 | 1 | **102** | — |
| 8 N. Wilkesboro | #42 (Lee Petty) | 2 | 90 | — | — | — | **90** | — |
| **Total** | | | **340** | **0** | **1** | **1** | **342** | max **344** |

---

## 3. How each title was decided

### Drivers: Red Byron, 368

| | Finish pts | Pole | Led | Most | Total | Max |
|---|---|---|---|---|---|---|
| Red Byron | 360 | 5 | 2 | 1 | **368** | 370 |
| Lee Petty | 340 | 0 | 1 | 1 | **342** | 344 |
| Bob Flock | 290 | 5 | 4 | 1 | **300** | 301 |

- Byron leads Petty by 26. Petty's possible maximum (344) is below
  Byron's confirmed 368, so **no open bonus can change the title.**
- Byron's and Petty's open points are all at Langhorne.

### Owners: Raymond Parks #22, 368

| | Finish pts | Pole | Led | Most | Total | Max |
|---|---|---|---|---|---|---|
| Parks #22 | 360 | 5 | 2 | 1 | **368** | 370 |
| Christian #7 | 360 | 0 | 3 | 1 | **364** | 365 |
| Petty Enterprises #42 | 340 | 0 | 1 | 1 | **342** | 344 |

- **Parks #22 and Christian #7 scored the same finishing points (360) and
  the same two wins.** The title was decided by bonuses: Parks #22 earned
  8 (Langhorne pole 5, led 2, most laps 1) and Christian #7 earned 4
  (led 3, most laps 1).
- Christian #7's only open bonus is Bob Flock as possible most-laps leader
  at Langhorne (+1), giving at most 365. **No open bonus can change the
  title.**
- Without Q5, Bob Flock's start from 1st at Occoneechee would have been a
  +5 pole and Christian #7 would have had 369. Q5 recorded no qualifying
  pole there, so it is not counted.
- No owner entry outside these three can reach 368 (4th: Ed Hastings #5,
  210, max 211).
