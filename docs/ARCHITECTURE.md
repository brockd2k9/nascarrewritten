# NASCAR Rewritten — Architecture

Status: **Approved** (Phase 0). This document is the reference for every later phase.
When a decision here changes, update this file in the same commit as the code.

---

## 1. Purpose and premise

NASCAR Rewritten is a historical statistics archive and encyclopedia for an
**alternate-history NASCAR universe** that begins in 1948. Roughly 80% of real
outcomes remain recognizable; roughly 20% differ.

The public website behaves as if **it is currently 1992**: the latest completed
season is 1991. The site combines three things:

- a series website (schedule, results, standings, news),
- a statistics reference (complete results, career/season/track statistics, records),
- a historical encyclopedia (biographies, team/manufacturer/track histories, recaps).

The public site must read as a **genuine historical archive**. Nothing public
reveals that the universe is alternate-history.

## 2. Guiding rules

1. **Race results are the single source of truth.** Career statistics, standings,
   champions, winners, poles and records are *derived* by the statistics engine.
   They are never typed in and never hardcoded in prose or UI.
2. **Unknown is not zero.** A `null` means "not known". Every aggregate carries a
   completeness flag, and the UI marks incomplete figures (†) instead of silently
   treating unknowns as zero.
3. **No invented data.** The system accepts incomplete history. It never fabricates
   a value to fill a gap.
4. **Every change is recorded.** All writes go through the domain layer, which
   records a ChangeSet with before/after snapshots.
5. **Continuity is enforced, not hoped for.** Integrity checks, season locks,
   impact previews and stale-prose detection protect the timeline.
6. **No dead ends.** Public navigation only links to sections that are actually
   built and backed by data.
7. **Expandable.** Additional series, seasons after 1991, and editor roles are
   supported by the schema from day one.

## 3. Approved decisions

| # | Decision |
|---|---|
| 1 | Premier series only for the initial build; schema supports additional series. |
| 2 | Standings are always calculated from results + the applicable points system. Historical corrections are `PointsAdjustment` rows with a mandatory documented reason. No manual standings overrides. |
| 3 | Both drivers' and owners' championships. Owner points accrue per car (team + car number) per season, matching historical practice. |
| 4 | Alternate-history divergence markers (`canonStatus`, `DivergenceNote`) are **admin-only**. |
| 5 | Visual direction: a 1992 print press guide / yearbook adapted to a modern website. Not a literal early-web/BBS look. No real series or sponsor logos. |
| 6 | One administrator initially; `AdminUser.role` supports ADMIN / EDITOR / VIEWER for later. |
| 7 | Local development first (PostgreSQL locally or via Docker Compose). Hosting decided later. |
| 8 | The starting driver receives official credit. Relief drivers are stored separately (`ReliefDriver`). Substitute drivers (who replaced the entered driver before the start) are credited and the replaced driver is recorded (`substituteForId`). |
| 9 | Qualifying speeds/times, DNQs, prize money, crew chiefs and other historical fields exist from the beginning; unknown values stay `null`. |
| 10 | Recaps and biographies support manual writing and AI-assisted drafts. AI-assisted revisions can never be published without an explicit administrator approval, which is recorded. |

### Additional requirements (approved with the architecture)

- **A. Driver database.** People can exist before their first start (prospects).
  Biographies, career timelines (`PersonTimelineEvent`) and pre-NASCAR history are
  supported. "First start", "active", "retired" are derived from results where
  possible; timeline events record everything else.
- **B. Race entries.** An entry is any car that appeared on an entry list, not just
  classified finishers. `entryOutcome`: STARTED, DID_NOT_QUALIFY, WITHDRAWN,
  DID_NOT_START, DISQUALIFIED, UNKNOWN. Finishing status is separate
  (`finishStatusText` + `finishStatusCategory`).
- **C. Recap editor.** Admin editor for race recaps and season summaries (and
  biographies, histories, articles) with drafts, saving, revision history and
  publishing. AI drafting (later phase) builds its prompt only from database facts
  and always lands as an unpublished draft.
- **D. Data integrity.** Unknown never becomes zero; incomplete records are
  labelled both in the admin and on public pages.
- **E. Administration.** Drivers, teams, tracks, seasons, races, results, points
  systems, biographies and recaps are all managed without editing code.

## 4. Technology

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js (App Router) + React + TypeScript | Server components for archive pages; server actions for admin writes. |
| Styling | Tailwind CSS v4 | Custom design tokens; no UI kit. |
| Database | PostgreSQL 16 | Full-text search via `tsvector`/`pg_trgm` (Phase 5). |
| ORM | Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`) | Raw SQL for heavy aggregates where needed. |
| Validation | Zod | Shared by admin forms, imports and points-system rules. |
| Auth | Custom credentials auth with database sessions | See §4.1. |
| Tests | Vitest (unit, engine golden fixtures); Playwright (e2e, later) | |

### 4.1 Authentication (deviation from the original proposal)

The proposal named Auth.js. At the time of building, Auth.js v5 (the App Router
version) is still a beta release, and the only requirement is a single
credentials-based administrator. We therefore use a small, auditable
implementation instead:

- `AdminUser` with a scrypt password hash (Node `crypto`, no native deps).
- `AdminSession` rows holding a SHA-256 hash of a random 32-byte token; the raw
  token lives only in an `HttpOnly`, `SameSite=Lax`, `Secure`-in-production cookie.
- Sessions expire (14 days) and can be revoked by deleting the row.
- `requireAdmin()` is called by the admin layout **and** by every server action.
- Roles are on the user record so editor accounts can be added later.

Switching to Auth.js later is contained to `src/lib/auth/`.

### 4.2 Code layout

```
prisma/                schema, migrations, seed
src/app/(public)/      public archive pages
src/app/admin/         admin dashboard (auth-protected)
src/app/login/         admin sign-in
src/components/        design-system and shared UI
src/domain/            entity services — every write goes through here (audited)
src/lib/               db client, auth, universe clock, formatting, validation
src/stats/             statistics engine (Phase 2) — pure, framework-free
src/import/            CSV/JSON import pipeline (Phase 3)
docs/                  this document and later references
```

## 5. Data model

Three groups of tables.

### 5.1 Canonical facts (entered by the administrator)

- **UniverseSetting** (singleton): `currentDate` (1992-02-01). The latest
  completed season is derived from it.
- **Series** → **SeriesName** (name history by year range) → **Season**
  (`year`, `status`, `isLocked`, driver and owner points systems, summary).
- **PointsSystem**: `kind` + `rules` JSON validated by Zod. From Phase 2 every
  system is saved as `COMPOSITE` rules (see §6.3); legacy `POSITION_TABLE` rules
  are normalised on read.
  **PointsAdjustment**: season, championship (DRIVER/OWNER), person or team +
  car number, optional race, `delta`, mandatory `reason`.
- **Track** → **TrackName** (name history) and **TrackLayout** (length, surface,
  shape, banking, valid years).
- **Race**: season, round (null for non-points events), date + precision, track
  and layout, type, status, `countsForPoints`, `countsForWins`, `countsForStats`
  (false for exhibitions by default), scheduled/actual laps and distance, average
  speed, duration, attendance, purse, optional points-system override.
  Phase 2 race-day facts: `resultsState` (NOT_ENTERED / DRAFT / PUBLISHED) and
  `resultsPublishedAt`; official aggregates `cautions`, `cautionLaps`, `leaders`,
  `leadChanges`; margin (`marginOfVictory` text plus `marginLaps`/`marginSeconds`);
  weather (`weatherOutcome`, `weather` conditions text, `rain`, `trackConditions`,
  `temperatureF`, `originalDate`, `weatherDelayCount`, `weatherDelayMinutes`,
  `weatherNotes`, `shortenedReason`); pole (`poleEntryId`, `poleNotAwarded`);
  fastest race lap (`fastestLapEntryId`, time, speed, lap number).
- **WeatherDelay** (many per race: lap, minutes, stop/resume times, reason),
  **Caution** (number, start lap, green lap, laps, reason, involved drivers via
  **CautionDriver**), **RedFlag** (number, lap, minutes, times, reason; never
  counted as caution laps), **LeadSegment** (entry, from lap, to lap: the
  lap-by-lap structure, ready for detail; today leaders are entered as laps led
  per entry), **RaceDataStatus** (race × category → VERIFIED / PROVISIONAL /
  INCOMPLETE / UNKNOWN with notes; categories RESULTS, QUALIFYING, LAPS_LED,
  CAUTIONS, RED_FLAGS, WEATHER, FASTEST_LAP, PRIZE_MONEY).
- **Person** (drivers, owners, crew chiefs — one person can hold several roles)
  → **PersonAlias**, **PersonTimelineEvent**. Birth/death dates carry a precision.
- **Team** → **TeamName** (name history), **TeamOwnership** (person, dates, share).
- **Manufacturer** → **CarModel**.
- **RaceEntry**: one row per car per race. Credited driver, `substituteForId`,
  team, car number (string: "0", "00", "7A"), make and model, sponsor, crew chief,
  `entryOutcome` (FINISHED, DNF, STARTED = started/status unknown,
  DID_NOT_QUALIFY, WITHDRAWN, DID_NOT_START, DISQUALIFIED, UNKNOWN), qualifying
  position/speed/time, start and finish position, laps completed, laps led,
  finish status text, prize money, `pointsEligible`, grid `sortOrder`. `recordedDriverName` keeps the
  name exactly as a source recorded it when the identity is unresolved.
- **ReliefDriver**: entry, person, laps/lap range.

### 5.2 Content

- **ContentDocument**: kind (RACE_RECAP, SEASON_SUMMARY, BIOGRAPHY, TEAM_HISTORY,
  TRACK_HISTORY, MANUFACTURER_HISTORY, ARTICLE), the entity it belongs to, and a
  pointer to its published revision.
- **ContentRevision**: markdown body, origin (MANUAL / AI_ASSISTED), status
  (DRAFT, PENDING_REVIEW, PUBLISHED, SUPERSEDED, REJECTED), author, approver,
  approval time, AI generation context. The public site only ever reads the
  revision referenced by `publishedRevisionId`.

### 5.3 Continuity and administration

- **ChangeSet** / **ChangeRecord**: every write; entity type, id, operation,
  before/after JSON. Reversible.
- **SlugRedirect**: old slugs keep resolving after renames.
- **DivergenceNote** + `canonStatus` (HISTORICAL / ALTERED / INVENTED / UNREVIEWED)
  on races, entries, people, teams, tracks: the admin-only alternate-history ledger.
- **AdminUser**, **AdminSession**.

### 5.4 Derived statistics (written only by the engine)

Every row is replaced by each rebuild; nothing here is edited by hand.

| Table | Key | Contents |
|---|---|---|
| **EntryStat** | entry | start / win / pole / top 5 / top 10 / DNF / DQ flags, counts-for-stats, driver and owner points (null = unknown), itemised points detail |
| **RaceStat** | race | winner and pole entry, starters, cautions, caution laps, red flags and minutes, leaders, lead changes, weather delays and minutes, delayed / shortened / postponed / cancelled, completeness per category, validation issues |
| **StatLine** | scope, subject, id, season, track | one line per (CAREER / SEASON / TRACK) × (DRIVER / TEAM / MANUFACTURER, plus OWNER_CAR season lines): entries, starts, wins, poles, top 5/10, DNF, DQ, DNQ, average start/finish with known counts, laps completed and led with known counts, races led, prize money, percentages, points, final position, behind, championships, wins from pole / outside top 10, fastest laps, shortened/delayed wins, streaks, best qualifying and race-lap speeds |
| **StandingsRow** | season, championship, round, subject | position (ties share), points, unknown-points races, starts, wins, poles, top 5/10, DNF, laps led, behind, change, tied, tiebreak text, final flag |
| **EventAggregate** | ALL / SEASON / TRACK / LAYOUT scope | races; delayed, shortened, postponed, cancelled (with a weather-known count); cautions, caution laps, red flags, red-flag minutes, lead changes (each with a known count); averages and maxima |
| **RecordEntry** | record, track, layout, period, rank | ranked holders with display value, subject, season and race context |
| **StatsRun** | run | status, trigger (ChangeSet or script), engine version, input checksum, timings, summary |

### 5.5 Key integrity rules

- Champions, winners and standings are never stored on Season or Race; a pole is
  stored only when it was not simply the fastest qualifier (`poleEntryId`).
- Database CHECK constraints: non-negative weather and margin values, positive
  fastest lap, a published race has a publish time, caution green lap ≥ start
  lap, lead segment end ≥ start, non-negative delay and red-flag minutes.
- A car model's manufacturer must match the entry's manufacturer.
- Finish positions are unique per race; started entries only.
- Partial dates (`DatePrecision`: DAY / MONTH / YEAR / UNKNOWN) are stored as the
  first day of the known period and always displayed at their precision.
- Money is `Decimal(12,2)`; speeds are `Decimal(7,3)`.

## 6. Statistics engine

`src/stats/` is pure TypeScript with no database or framework imports:
`computeAll(input)` takes plain race, entry and season records and returns every
derived row. `src/stats/db.ts` loads the input, runs the engine and replaces the
derived tables in one transaction. The same function backs automatic
recalculation, `npm run stats:rebuild` and `npm run stats:verify`, so there is
exactly one place where any statistic is defined.

### 6.1 What the engine reads

- Premier-series races whose results are **PUBLISHED** (plus CANCELLED races, for
  weather counts). Draft results never reach any statistic.
- The universe clock: a race counts if its date is on or before `currentDate`;
  an undated race counts if its season is before the current year.
- `countsForStats = false` (exhibitions by default) keeps a race out of career,
  season, track and record statistics. `countsForPoints` and `countsForWins`
  apply separately, so career eligibility and points eligibility are independent.

### 6.2 Definitions

| Term | Rule |
|---|---|
| Start | outcome FINISHED, DNF, STARTED or DISQUALIFIED — or UNKNOWN with a start or finish position. DNQ, withdrawn and DNS are never starts. |
| Win | a starter classified 1st, not disqualified, in a race that `countsForWins`. Credit goes to the starting driver; relief drivers are recorded but get no win. |
| Top 5 / Top 10 | a starter, not disqualified, finishing 1–5 / 1–10. |
| DNF | outcome DNF only. A weather delay or a weather-shortened race is never a DNF; a car running at the end of a shortened race finished it. |
| DQ | a start and a DQ; no win, top 5, top 10 or finishing-position credit, and no points unless the system sets `disqualifiedEarnPoints`. |
| Pole | none when `poleNotAwarded`; otherwise `poleEntryId` if set; otherwise the single entry with qualifying position 1; otherwise unknown. |
| Laps led | unknown values count as 0 only when the known values already add up to the laps run. |
| Led most laps | known when the highest known figure is more than any unknown entry could have led. |
| Cautions | the official aggregate if entered; else the number of itemised cautions; else 0 if the CAUTIONS data status is Verified/Provisional; else unknown. Caution laps likewise (itemised laps are summed only when every row has laps and the count matches). |
| Red flags | itemised rows; 0 when the RED_FLAGS status is Verified/Provisional; else unknown. Red-flag time is never added to caution laps. |
| Weather | delayed = outcome DELAYED or DELAYED_AND_SHORTENED (or delays recorded when no outcome is set); shortened = SHORTENED or DELAYED_AND_SHORTENED; postponed and cancelled by outcome. Delay totals use the aggregate fields, else the itemised delays. |
| Averages | sums of known values divided by the count of known values; the known count is stored beside every total. |

Unknown is never zero: a total built from incomplete inputs is shown with a "+"
(a minimum), and an average with no known inputs is unknown.

### 6.3 Points

A points system is a list of reusable rule components, each handled by one
function in `src/stats/rules.ts`. An entry's total is the sum of its components;
if any component needs a fact that is unknown the total is unknown.

| Component | Points |
|---|---|
| POSITION_TABLE | by finishing position, with a value for positions beyond the table |
| DISTANCE_BANDS | position table chosen by race distance (scheduled or actual miles) |
| LAPS_COMPLETED | `perLap` × laps completed |
| START_BONUS | for starting |
| WIN_BONUS | for winning |
| LED_LAP_BONUS | for leading at least one lap |
| MOST_LAPS_LED_BONUS | for leading the most laps (every driver tied for the most receives it) |
| POLE_BONUS | for the pole |
| QUALIFYING_TABLE | by qualifying position |

Plus `disqualifiedEarnPoints`, `rounding` (none / round / floor) and an ordered
list of tiebreakers. Owner points use the owner system, else the driver system;
a race-level override applies to both. Entries with `pointsEligible = false`
score nothing but keep every other statistic.

### 6.4 Standings

Replayed race by race for each season and championship (drivers; owners keyed by
team + car number). Order: points, then the season's tiebreakers in the order configured (choices:
most wins, best-finish countback, most top 5s, top 10s, poles, laps led; default
most wins then countback). Subjects still
equal share a position and are marked tied. PointsAdjustments carry a mandatory
reason; one linked to a race applies from that round on, otherwise to the final
standings. Champions are awarded only when the season status is COMPLETE.

### 6.5 Streaks

Win, top-5, top-10 and pole streaks run over a driver's own starts in order; an
unknown result ends the streak. Consecutive starts run over every stat-counting
race of the season sequence. Winning-season streaks run over seasons that have
results.

### 6.6 Records

`RECORD_DEFS` in `src/stats/records.ts` declares every record (key, title, group,
scope GLOBAL / TRACK / LAYOUT, unit, direction, minimum). Rankings use
competition ranking with everyone tied at the cut-off included (top 25 globally,
top 10 at a track). Track records are produced for all time and for each decade.
Speed and lap-time records are always per layout, never combined across
configurations; race fastest laps are kept separate from qualifying and from
official track records. Rate records have minimums (50 starts for career rates,
10 finishes in a season, 5 at a track).

### 6.7 Validation and completeness

`analyzeRace` reports errors (block publishing) and warnings: duplicate
finish/start/qualifying positions, finishes beyond the field or with gaps, a
non-starter with a finish, no winner, laps led over the laps run, laps over the
race distance, fastest lap by a non-starter, itemised cautions/delays exceeding
the totals, caution laps exceeding the race, overlapping lead segments, a
VERIFIED status with gaps, and more. Each data category gets a completeness
status: the administrator's status wins (but VERIFIED with gaps becomes
INCOMPLETE with a warning); with no status, no data → UNKNOWN, gaps →
INCOMPLETE, otherwise PROVISIONAL.

### 6.8 Recalculation

- Any audited write that touches published results (results, race-day details,
  cautions, red flags, delays, data status, adjustments, a points system in use,
  a season or race with published results, the universe clock) rebuilds every
  derived table **inside the same transaction** as the change. If the rebuild
  fails, the change is rolled back.
- Rebuilds are serialised with a Postgres advisory lock and stamped in StatsRun
  with the engine version and an input checksum.
- `npm run stats:rebuild` recalculates everything. `npm run stats:verify`
  recalculates in memory and diffs against the stored tables (exit 1 on
  differences). Both are also on **Admin → Statistics Engine**.
- Season locking still applies: a locked season refuses result edits until it is
  unlocked with a reason, and every change remains in the ChangeSet history.

## 7. Alternate-history continuity

1. Every write is a ChangeSet (draft → impact preview → publish in Phase 6).
2. Impact preview: shadow recompute and diff of champions, totals and records.
3. Season locking with mandatory unlock reason.
4. Integrity report (positions, dates vs. birth/death, model years, layout
   validity, laps-led sums, duplicate car numbers, winner laps).
5. Stale-prose detection when underlying statistics change after a text was edited.
6. Stable IDs and slug redirects.
7. Universe clock: `currentDate` controls public visibility (seasons after the
   current year are hidden), ages and "active" status. Moving to 1993 is a setting.
8. Divergence ledger (admin-only).

## 8. Website structure

Visual direction: 1992 press guide / yearbook — condensed bold headlines, agate
stat tables with hairline rules, tabular numerals, paper-white background, black
mastheads, racing red and gold accents.

| Section | URL |
|---|---|
| Home | `/` |
| Seasons | `/seasons`, `/seasons/[year]`, `/seasons/[year]/standings` (`?round=`, `?owners=1`) |
| Races | `/seasons/[year]/races/[slug]` |
| Drivers | `/drivers`, `/drivers/[slug]`, `/drivers/[slug]/tracks/[trackSlug]` (race log at a track) |
| Teams | `/teams`, `/teams/[slug]` |
| Manufacturers | `/manufacturers`, `/manufacturers/[slug]` |
| Tracks | `/tracks`, `/tracks/[slug]` (`?period=1960s`) |
| Record Book | `/records` (search, category filter, sortable tables) |
| Compare / Search | `/compare`, `/search` (Phase 5) |
| Admin | `/admin/...` |

## 9. Roadmap

| Phase | Scope |
|---|---|
| 1 | Foundation: scaffold, full canonical schema + migrations, audited write layer, auth, design system, navigation, data-driven homepage, admin dashboard with management of series, seasons, points systems, tracks, people, teams, manufacturers, races, content (recap/summary/bio editor), divergence notes and change history. |
| 2 | **Done.** Results grid, race-day editors (weather, delays, cautions, red flags, pole, fastest lap, completeness), composite points systems, adjustments, statistics engine with derived tables, automatic recalculation, rebuild/verify, standings, record book, statistics on race, season, driver, track, team and manufacturer pages, hand-verified engine tests. |
| 3 | CSV/JSON import: templates, mapping, validation, name resolution, dry-run impact. |
| 4 | Full driver/team/manufacturer/track pages, live statistic tokens in prose, articles, AI-assisted drafting with mandatory approval. |
| 5 | Record progression, full-text search, driver comparison. |
| 6 | Continuity tooling: draft ChangeSets, shadow impact diffs, rollback UI, integrity report, stale-prose flags. |
| 7 | Population (by the administrator via import), performance, deployment. |
