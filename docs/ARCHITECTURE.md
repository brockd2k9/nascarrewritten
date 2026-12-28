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
| 1 | Premier series only for the initial build; schema supports additional series. **Superseded December 26, 2026:** the NASCAR Grand National Series (1987–) is a second national series; see §14. |
| 2 | Standings are always calculated from results + the applicable points system. Historical corrections are `PointsAdjustment` rows with a mandatory documented reason. No manual standings overrides. |
| 3 | Both drivers' and owners' championships. Owner points accrue per car (team + car number) per season, matching historical practice. |
| 4 | Alternate-history divergence markers (`canonStatus`, `DivergenceNote`) are **admin-only**. |
| 5 | Visual direction: a professional modern sports statistics site — white pages, black header, racing red navigation bar, racing red accents, condensed sans-serif headlines (Barlow Condensed), Inter body text, dense striped statistics tables; light-gray page with white cards, a results strip, dark hero bands with racing stripes and car-number badges (added the same day after the administrator asked for a bolder look in the style of major sports league sites). (Changed December 21, 2026 at the administrator's request from the original 1992 press-guide look: no cream paper, gold rules, serif text or italic masthead.) No sponsor logos. The masthead shows the site's own NASCAR Rewritten logo (`public/nascar-rewritten-logo.png`, supplied by the administrator on December 21, 2026). |
| 6 | One administrator initially; `AdminUser.role` supports ADMIN / EDITOR / VIEWER for later. |
| 7 | Local development first (PostgreSQL locally or via Docker Compose). Hosting decided later: Vercel (Hobby, free) with Neon PostgreSQL, set up December 21, 2026; Cloudflare Workers also supported but needs Workers Paid (§4.3). |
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
src/editorial/         editorial system (Phase 4): sections, live tokens, fact checker,
                       staleness, timeline, AI drafting (src/editorial/ai)
src/media/             image identification and file storage (Phase 4; R2 on Cloudflare)
src/simulation/        Simulation Center engine (§13) — pure, deterministic, framework-free
docs/                  this document and later references
```

### 4.3 Hosting

**Vercel (the free option).** Vercel runs the app as ordinary Node
functions, so nothing in the app changes except where photos go: Vercel keeps
no files between requests, so on Vercel (`VERCEL` set, or
`MEDIA_STORAGE=database`) the bytes are stored in the `MediaFile` table,
keyed like the files on disk. `vercel-build` runs
`scripts/prepare-database.mjs` (migrations, seed, archive bootstrap, described
below) on production deploys only, over Neon's direct connection when one is
set, then `next build`. Limits that matter: request bodies over 4.5 MB are
refused (large photos and imports), and Neon's free plan holds 0.5 GB.
Rehearsed on a fresh database: the bootstrapped archive matched the local one,
a preview build left the database untouched, and the built site, run with
Vercel's environment, served the archive pages, signed in, stored and served
a photo from the database, and completed a race and a season simulation.

**Cloudflare Workers.** Needs Workers Paid: the Worker exceeds the free
plan's 3 MB.

The site is built with `@opennextjs/cloudflare` and runs as one Worker
(`wrangler.jsonc`, `nodejs_compat`). The database is a hosted PostgreSQL,
reached over TCP by `pg` through `@prisma/adapter-pg`. Setup steps are in the
README (Hosting on Cloudflare).

| Concern | How it is handled |
|---|---|
| Prisma's query compiler | Workers cannot compile WebAssembly at run time. For the Worker build, `scripts/prisma-generate-workers.mjs` generates the client with `runtime = "workerd"` (pre-compiled module); the committed schema keeps the Node runtime for dev, scripts and tests. |
| Database connections | A socket belongs to the request that opened it. On Workers `src/lib/db.ts` keeps one client per request (keyed on the request's execution context); on Node, one per process. |
| Request context | `src/lib/cloudflare.ts` reads the adapter's per-request global. Importing the adapter into app code makes file tracing take in all of `node_modules`. |
| Bundle size | The Workers Prisma client is loaded through Turbopack's wasm loader, whose dynamic file pattern traces the whole project. For the Cloudflare build (`NEXT_BUILD_TARGET=cloudflare`) `next.config.ts` excludes build, test and tooling packages and Prisma's unused compilers. Result: about 4.4 MB compressed (Workers Paid; limit 10 MB). |
| Images | R2 bucket bound as `MEDIA_BUCKET` (`src/media/storage.ts`); local disk elsewhere. |
| Password hashing | `node:crypto` scrypt (`nodejs_compat`), unchanged. |
| Simulation jobs | `after()` runs them in the Worker after the response (`waitUntil`). A 1949 race and the full 1949 season each completed in about 4 s in the rehearsal. Work past the Workers time limits (much longer seasons) would leave a job without heartbeat, which "Recover stalled jobs" marks failed. `npm run sim:worker` cannot run on Workers; it can run from any machine with `DATABASE_URL` pointing at the hosted database. |
| Build | Workers Builds runs `npm run deploy` or the default `npx wrangler deploy`; for the latter, `build.command` in `wrangler.jsonc` runs `scripts/cloudflare-deploy.mjs --no-deploy` first, and the script skips that second build when it started wrangler itself. Node.js comes from `.node-version`: wrangler 4 refuses anything older than 22.19, which fails a build before it starts. |
| Secrets | `DATABASE_URL` (and the optional AI key) are Worker secrets set in the dashboard, never in `wrangler.jsonc`. |
| Database preparation | `npm run deploy` runs `scripts/prepare-database.mjs` (migrations, the seed and `scripts/archive-bootstrap.ts`) when `DATABASE_URL` is set for the build. The bootstrap fills an empty database from the committed, approved files through the same audited scripts; each part runs only if absent, and nothing is approved, published or locked. |

Rehearsed on a fresh database before the first deploy: the bootstrapped
archive matched the local one row for row (210 entries, 1,082 standings rows,
11 storylines with 65 links and 28 beats, 17 unpublished drafts, 1949
complete and unlocked). Statistics verified. A second run changed nothing.
The built Worker, run locally in workerd, served the archive pages, signed in,
stored and served an image through R2, and completed a race and a season
simulation.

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
  Finishing intervals: `RaceEntry.intervalSeconds` holds the seconds behind the
  winner for a lead-lap car (an approved simulation entered in the archive
  stores its own; `scripts/sim-intervals-enter.ts` fills them, on deploy, for
  simulations entered before the column existed). Laps down are never stored:
  the race page works them out from the laps completed, and uses the race's
  margin for the runner-up when no interval is recorded. A lead-lap car with
  no recorded gap shows "Lead lap".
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
- Phase 4 additions — see §10: document subtitle, byline, article category,
  tags, `featured`, `needsReview`, `factSnapshot`; revision `sections` (JSON,
  the source of the text) and `checks` (the stored fact check);
  **ContentRelation** (article ↔ drivers, races, teams, tracks, makes, seasons),
  **ContentReviewFlag**, **MediaAsset** / **MediaLink**, **TimelineEvent**
  (optionally linked to a divergence note), **FeatureSlot** (front page).

### 5.3 Continuity and administration

- **ChangeSet** / **ChangeRecord**: every write; entity type, id, operation,
  before/after JSON. Reversible.
- **SlugRedirect**: old slugs keep resolving after renames.
- **DivergenceNote** + `canonStatus` (HISTORICAL / ALTERED / INVENTED / UNREVIEWED)
  on races, entries, people, teams, tracks: the admin-only alternate-history ledger.
- **SeasonPlan** (+ **SeasonPlanStanding**, **SeasonPlanItem**) (Phase 5): the
  established canon for one archive year, keyed by year rather than by Season row
  so planning never creates a public season page. Draft → approved (read-only
  until reopened with a reason) → approved as complete.
- **DivergenceNote** decisions (Phase 5): `decision` PROPOSED / APPROVED /
  REJECTED, long-term consequences, `affectedYears`, and **DivergenceLink**s to
  the people, teams, makes, tracks, races and seasons a decision concerns.
- **ContinuityRun** (stored checker results), **ContinuityException** (an
  approved, reasoned exception for one finding, keyed by its stable finding key).
- **ResearchReference**: admin-only sources and notes with confidence
  (verified, single source, conflicting, unverified, deliberate alternate
  history), attachable to a season year, race, person, team, make, track or
  decision.
- `Person.debutYear` and `Manufacturer.firstYear`/`lastYear`: canon facts the
  continuity checker tests participation against. Blank = not established.
- **Storyline** (+ **StorylineLink**, **StorylineBeat**) (Phase 5.1): a
  rivalry, storyline or news development that runs across seasons, with the
  records it involves (and their part in it) and a beat for each development,
  tied to the race, text, timeline event or decision that documents it.
  Proposed / approved / rejected like decisions. Season plan items can address
  a storyline (`SeasonPlanItem.storylineId`).
- **AdminUser**, **AdminSession**.
- **ImportBatch** / **ImportFile** (Phase 3): one import — files (raw content,
  type, column mapping), match decisions, publishing options, the stored dry-run
  report, approval (who, when, reason), the committed ChangeSet, counts, statistics
  status, and its rollback ChangeSet. `ContentOrigin.IMPORTED` marks text that
  came from an import.

### 5.4 Derived statistics (written only by the engine)

Every row is replaced by each rebuild; nothing here is edited by hand.

| Table | Key | Contents |
|---|---|---|
| **EntryStat** | entry | start / win / pole / top 5 / top 10 / DNF / DQ flags, counts-for-stats, driver and owner points (null = unknown), itemised points detail |
| **RaceStat** | race | winner and pole entry, starters, cautions, caution laps, red flags and minutes, leaders, lead changes, weather delays and minutes, delayed / shortened / postponed / cancelled, completeness per category, validation issues |
| **StatLine** | scope, subject, id, season, track | one line per (CAREER / SEASON / TRACK) × (DRIVER / TEAM / MANUFACTURER, plus OWNER_CAR season lines): entries, starts, wins, poles, top 5/10, DNF, DQ, DNQ, average start/finish with known counts, laps completed and led with known counts, races led, prize money, percentages, points, final position, behind, championships, wins from pole / outside top 10, fastest laps, shortened/delayed wins, streaks, best qualifying and race-lap speeds |
| **StandingsRow** | season, championship, round, subject | position (ties share), points, unknown-points races, starts, wins, poles, top 5/10, DNF, laps led, behind, change, tied, tiebreak text, final flag |
| **EventAggregate** | series, ALL / SEASON / TRACK / LAYOUT scope | races; delayed, shortened, postponed, cancelled (with a weather-known count); cautions, caution laps, red flags, red-flag minutes, lead changes (each with a known count); averages and maxima |
| **RecordEntry** | series, record, track, layout, period, rank | ranked holders with display value, subject, season and race context |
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

- Races whose results are **PUBLISHED** (plus CANCELLED races, for weather
  counts), **one series at a time**: `computeSeries()` runs `computeAll()` once
  per series and merges the output (§14.2). Draft results never reach any
  statistic.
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
function in `src/stats/rules.ts`. Each component returns **confirmed** points
and, where a fact is undocumented, **possible** points. An entry's total is
the sum of the confirmed points; its **maximum** adds the possible points
(shown in the admin, never counted). A total is unknown only when a fact the
total cannot do without is unknown (e.g. finishing position, or the distance
of a shortened race).

| Component | Points |
|---|---|
| POSITION_TABLE | by finishing position, with a value for positions beyond the table |
| DISTANCE_BANDS | position table chosen by race distance (scheduled or actual miles) |
| LAPS_COMPLETED | `perLap` × laps completed |
| START_BONUS | for starting |
| WIN_BONUS | for winning |
| LED_LAP_BONUS | for leading at least one lap: from the lap count, else the entry's documented "led a lap" (`RaceEntry.ledLap`); undocumented = possible only |
| MOST_LAPS_LED_BONUS | for leading the most laps (every driver tied for the most receives it), only when established: from complete lap counts, or the race's documented `mostLapsLedEntryId`; otherwise nobody, and the cars that could have led the most show it as possible |
| POLE_BONUS | for the officially recorded pole (`Race.poleEntryId`), only when `poleMethod` is QUALIFYING; never inferred from qualifying order (an unrecorded pole is possible only for the car that qualified 1st) |
| QUALIFYING_TABLE | by qualifying position |

Plus `disqualifiedEarnPoints`, `rounding` (none / round / floor), `zeroFloor`
(none; RUNNING — a penalty stops the championship total at zero; FINAL — the
total is never shown below zero but penalties still count),
`minimumDistanceForPoints` (a race stopped before this fraction of its
scheduled laps, or miles, pays nothing; past it, full points; shortened with
no recorded distance, unknown) and an ordered list of tiebreakers. The race
fields `lapLeadersComplete` (unmarked cars did not lead) and the warnings
`POLE_NOT_RECORDED` and `MOST_LED_UNKNOWN` support these rules. The
administrator's NASCAR Rewritten system is the preset
`NASCAR_REWRITTEN_POINTS` in `src/stats/presets.ts`; its approved scoring
decisions (S1–S10) are in `docs/canon/scoring-decisions.md`. `WINSTON_CUP_POINTS` (190 to win) is also there, added once to the register by
`scripts/points-systems-enter.ts` on deploy; seasons use it only when chosen.
Owner points use the owner system, else the driver system;
a race-level override applies to both. Entries with `pointsEligible = false`
score nothing but keep every other statistic.

### 6.4 Standings

Replayed race by race for each season and championship (drivers; owners keyed by
team + car number). Order: points, then the season's tiebreakers in the order configured (choices:
most wins, best-finish countback, most top 5s, top 10s, poles, laps led; default
most wins then countback). Subjects still
equal share a position and are marked tied — except first place: a title tie
is flagged for an administrator ruling, no champion is credited, and the
continuity rule `TITLE_TIED` blocks the season's approval. Each row also
carries `maxPoints` (confirmed plus possible). PointsAdjustments carry a mandatory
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
- Deleting a race deletes its results, race-day details and points adjustments;
  deleting a season does the same for all its races (`src/domain/removal.ts`).
  Recaps, summaries and timeline events are kept but detached, and a published
  recap or summary is withdrawn. People, teams and tracks are untouched. A
  locked season refuses both.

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
8. Divergence ledger (admin-only), with proposed/approved/rejected decisions (Phase 5).
9. Cross-season continuity checker and per-season population workflow (Phase 5, §11).

## 8. Website structure

Visual direction: a modern professional sports statistics site (decision 5) —
a light-gray page with white cards, a results strip above the black header,
a sticky red navigation bar with a white active marker, dark hero bands with
red and yellow racing stripes, car-number badges, condensed bold headlines,
striped statistics tables with tabular numerals. Tokens and the card, hero and
section-title classes are in `src/app/globals.css`.

The results strip (`ResultsTicker`) and the home page's champion hero,
standings card and race-winner cards (`SeasonShowcase`) read only published
archive data through `loadShowcase()` (`src/lib/queries/showcase.ts`): the
most recent visible season with race entries. The champion hero appears only
for a COMPLETE season with a single points leader after the final round. A
driver's badge number is the number they ran most that season; a tie shows
no number.

| Section | URL |
|---|---|
| Home | `/` |
| Seasons | `/seasons`, `/seasons/[year]`, `/seasons/[year]/standings` (`?round=`, `?owners=1`) |
| Races | `/seasons/[year]/races/[slug]` |
| Drivers | `/drivers`, `/drivers/[slug]`, `/drivers/[slug]/tracks/[trackSlug]` (race log at a track) |
| Teams | `/teams`, `/teams/[slug]` |
| Manufacturers | `/manufacturers`, `/manufacturers/[slug]` |
| Tracks | `/tracks`, `/tracks/[slug]` (`?period=1960s`) |
| Crown Jewels | `/crown-jewels`, `/crown-jewels/[jewel]` (Daytona 500, World 600, Brickyard 400, Southern 500, Talladega 500) |
| Record Book | `/records` (search, category filter, sortable tables) |
| Timeline | `/timeline` (`?decade=`, `from`/`to`, `driver`, `team`, `track`, `make`, `category`, `detail=1–3`) |
| News archive | `/news` (`?category=`, `year`, `decade`, `q`, `driver`, `team`, `track`, `tag`, `page`), `/news/[slug]` |
| Media | `/media/[id]/[file]` (public images only; private or future-dated images to admins) |
| Compare / Search | `/compare`, `/search` (Phase 5) |
| Admin | `/admin/...` |

Crown jewel races are recognised by track and name, sponsor names included
(`src/stats/crown-jewels.ts`); Talladega's is the last points race there from
July on. `Race.crownJewel` is only an administrator's override. The numbers
are sums of `EntryStat` flags and recorded laps and finishes, so they need no
rebuild. A jewel appears once the visible schedule has one, so the Brickyard
400 stays off the site until the universe reaches it.

A driver's number, team and make can be changed for a whole season at once
(`src/domain/season-rides.ts`, `/admin/seasons/[id]/drivers`), or only in the
races with one of the driver's rides. A number another driver runs is refused
unless the owner chooses to trade. A new team brings its sponsor and crew chief
when it has another car in the race, otherwise both become unknown. Results are
not touched; when any race is published a reason is required and the statistics
are rebuilt. After the save, newsroom articles naming the old number, team or
make are rewritten, and edited ones flagged. Other seasons are not changed.

A driver can also be removed from a season or from one race
(`src/domain/driver-removal.ts`; the same pages, and the race's results page).
The entries go, with their relief stints, laps led, caution involvement and
hand-made points adjustments. In a race with results the cars behind move up,
on the grid too, and take the prize of their new place; gaps are measured to
the new winner; the pole passes to the next qualifier. Laps the driver led are
left without a leader. Published races need a reason, must still validate, and
rebuild the statistics; their newsroom articles are rewritten and other
articles naming the driver flagged. Deploys do not bring the driver back:
`schedules-enter.ts` enters each season once.

## 9. Historical data import (Phase 3)

All code is in `src/import/`. Every source is converted into one intermediate
form, the **bundle** (`bundle.ts`, zod-validated): points systems, seasons,
people, teams, tracks (with layouts), manufacturers (with models), races (with
entries, qualifying, cautions with involved drivers, red flags, weather delays,
lap-leader segments or totals, fastest lap, pole, data-completeness status,
recap), adjustments, standings claims, content and divergence notes.

| Module | Role |
|---|---|
| `csv.ts` | RFC-4180 parser (delimiter detection, quotes, BOM) and writer |
| `registry.ts` | The 18 import types, declared once: fields, synonyms for auto-mapping, examples, and the row → bundle converter. The wizard, templates and field reference are generated from it. **A new source or format only needs a converter to a bundle.** |
| `templates.ts` | CSV/JSON templates per type and the full-season template |
| `names.ts`, `match.ts` | Name parsing ("Petty, Richard", suffixes, nicknames), diminutives, similarity; scored candidates for people, teams (current and historical names), tracks (with city), makes (aliases), models and layouts (valid years) |
| `world.ts`, `load-world.ts` | A read-only snapshot of the archive the planner matches against |
| `plan.ts` | **Pure** planning: race identity (round → name → date), references and decisions, within-import duplicates, historical-consistency checks (ages, founded/closed and opened/closed years, model years, layout validity) and validation |
| `apply.ts` | Writes a plan through the audited layer; the **same code** runs for the dry run and the commit. Each race is written in a savepoint so one refused race does not abort the preview |
| `service.ts` | Batches: upload, mapping, decisions, options, `analyzeBatch` (dry run), `approveBatch` (commit), `rollbackBatch`, error-report CSV |
| `rollback.ts` | Generic reversal of a ChangeSet (newest first), refused when later changes touch the same records or the season is locked |

**Dry run.** `analyzeBatch` runs `applyPlan` in a database transaction, then
`rebuildStats`, `verifyStats`, champion comparison and printed-standings checks,
and always throws to roll back; the report is stored on the batch. Published
history is never modified by a preview.

**Commit.** `approveBatch` requires explicit confirmation, a clean preview, all
references decided, a skip/update decision for every differing existing race,
and a reason when existing records change. It runs inside `audited()` (one
ChangeSet), rebuilds statistics, verifies them in the same transaction, and
compares the counts with the preview; any difference ("the archive changed since
the preview"), error or verification failure rolls everything back and the batch
is marked FAILED with the reason.

**Matching rules.** Automatic only for an `id:`/`slug:` pin, a unique exact
full-name/alias match, or the full name written without the recorded middle
name when it is the sole candidate — and never with a conflicting birth year.
Everything else is presented with scored candidates; nothing uncertain is merged.
Decided spellings are stored as `PersonAlias`es.

**Updates.** Incoming race fields replace only what the file gives; incoming
lists (entries, cautions, red flags, delays, lead segments) replace the
archived list unless identical; a blank incoming value never erases a known
one. Existing people/teams/tracks named in entity files only have blanks filled
(conflicts are kept and reported). Published content is never replaced: an
import adds a draft revision.

**Validation.** Errors block (duplicate races/entries/finishing positions,
invalid references, dates outside the season or after the universe date, laps
beyond the race distance, laps led beyond laps, invalid cautions/red flags,
cancelled races with results, locked seasons, plus the engine's own race
checks). Missing historical information, printed points or standings that
differ from the engine, and historical inconsistencies are warnings — unknown
stays `null`.

**Continuity.** Canon status is taken from the file or the chosen default
(*Unreviewed*); divergence notes import into the ledger; the dashboard's
historical-vs-altered ratio counts imported records like any other.

**Tests.** `src/import/import.test.ts` (pure: CSV, names, matching, mapping,
templates, planning) and `src/import/import.dbtest.ts` (`npm run test:db`, on
the isolated `nascar_rewritten_unit_test` database: full-season import, preview
isolation, commit + verify, re-import, conflicts, matching decisions, invalid
data, missing information, locked seasons, divergence, rollback).
`e2e/phase3.spec.ts` drives the wizard end to end.

## 10. Editorial system (Phase 4)

The archive's prose — biographies, race recaps, season summaries, team, track
and manufacturer histories, and in-universe news articles — is written in the
admin and published through one workflow. The system is built; the historical
archive of texts is to be written with it, not generated in bulk.

**Structured text.** Every kind has fixed sections (`src/editorial/sections.ts`):
a biography has background, early career, debut, first victory, first title,
highlights, accomplishments, team changes, rivalries, championship battles,
setbacks, retirement and significance; a recap has preview, the race, key
moments, final laps, the winner, championship implications and significance;
and so on. Sections are stored as JSON on the revision and the markdown body is
composed from them. Articles have a single body. Every kind except articles has
a small-print "sources" aside.

**Live tokens.** Figures in prose are written as tokens, e.g.
`{{wins driver:alton-brisco season:1987}}`, `{{winner race:1987/brisco-200}}`,
`{{champion season:1987}}`, `{{name team:slug}}`,
`{{photo media:slug caption:"…"}}` (`tokens.ts`, resolved in one batch by
`token-resolve.ts` from the statistics engine's tables at render time). A
biography therefore never shows an out-of-date total. A broken token is an
error.

**Fact checker** (`factcheck.ts`, pure; context loaded by `fact-context.ts`).
Errors block publication with no override: a recap naming the wrong winner,
pole, finishing position or laps led; a wrong champion or title count; a wrong
statistic typed as a number; a driver placed on the wrong team; a driver who was
not in the race; text about unpublished results; references to years after the
universe date; article anachronisms; datelines before 1948; broken tokens and
links. Warnings do not block: no related records, statistics typed instead of
tokenised, unknown values, an incomplete season, a winner not mentioned, a
future dateline. The check runs on preview, on save (stored on the revision) and
again at publication.

**Staleness.** At publication the facts a text relied on are stored as
`factSnapshot` with dependency keys. After any audited change that rebuilds
statistics, `flagStaleContent` re-checks the published texts whose dependencies
changed; if a fact differs, the document is marked `needsReview` and a
**ContentReviewFlag** records the before/after. The editorial desk lists them.
"Mark reviewed" re-runs the check (refused if the text now contradicts the
record); publishing a corrected revision resolves the flag.

**Workflow.** Draft → preview & fact check → publish (approver and time
recorded) → unpublish / restore any earlier revision as a new draft. Imports add
drafts, never replace published text.

**News archive.** Articles have a dateline, category (race report, driver
news, team news, championship update, manufacturer news, track news, rule
change, historical development, interview, feature), byline as entered, tags,
related records and photographs. An article is public only when published
**and** its dateline is on or before the universe date; one dated after
February 1, 1992 may be written and approved in advance but stays hidden until
the clock reaches it.

**Media.** Images are uploaded to the library (JPEG, PNG, GIF, WebP,
identified by their bytes; SVG refused; 15 MB), stored content-addressed
(`storage/media/ab/<sha256>.<ext>`, or `MEDIA_DIR`; on Cloudflare the R2
bucket `MEDIA_BUCKET`, on Vercel the `MediaFile` table, same keys) with metadata: title,
type (portrait, race, victory lane, track, team, advertisement, editorial,
document), description, caption, year/date, photographer, source, rights,
public flag, admin notes. Credits are stored exactly as entered; blank is shown
as "Photographer unknown" — never invented. One image can be placed on any
number of documents, drivers, races, teams, tracks, makes and seasons
(**MediaLink**, lead or gallery, per-page caption), or inline with a photo
token. Deletion is refused while text places it.

Article pictures. A news article with no lead photo of its own shows, in
order: its driver's **article picture** (a MediaLink with role `ARTICLE`, one
per driver, set on the image's page; the driver is the article's own subject,
else the first driver linked to it), else the site's **default article
picture** (`UniverseSetting.defaultArticleMediaId`, chosen on an image's page),
else the built-in graphic `public/default-article-picture.png` (shown without
a caption). An article picture is not shown on the driver's own page. Only news
articles get a stand-in; recaps and profiles on other pages are unchanged.
(`fillArticlePictures` in `src/lib/queries/editorial.ts`.)

Profile pictures. A driver's portrait, a team's or manufacturer's logo and a
track's picture are the page's `PRIMARY` MediaLink (one per page; a new one
moves the old one to the gallery). Each admin edit page has a card that
uploads an image and sets it in one step (`setProfilePicture` in
`src/domain/media.ts`; a file already in the library is reused). The public
profile shows it at the top of the side column with its credit, and the
driver, team, track and manufacturer lists show it beside each name
(`profilePictures`, one query per list). Without one, a plain placeholder with
initials is shown; no image is ever made up. (`ProfilePicture` in
`src/components/public/ProfilePicture.tsx`.)

**Timeline** (`timeline.ts`). Merged at read time from the record — titles,
first wins (driver, team, make), wins, debuts, team foundings and closures,
track openings, reconfigurations and closures, points-system changes — plus
curated **TimelineEvent**s and public person events. Filters: years, driver,
team, track, make, category, and three detail levels. A curated event can be
started from a divergence note: only the in-universe outcome is copied, it
starts hidden, and the link to the note is admin-only. Nothing about canon
status or the ledger is shown publicly.

**Drafting assistant** (`src/editorial/ai`). `facts.ts` builds a fact sheet
for the document from the database only (results, statistics, standings,
recorded events; never admin notes, canon status or the ledger), as of the
article's dateline, with every gap listed. Two modes:

- *Archive template* — a deterministic scaffold from the sheet using tokens;
  no network.
- *AI model* — the sheet, rules and kind-specific JSON schema are sent through
  the Anthropic SDK (`provider.ts`). The model is chosen only by
  `EDITORIAL_AI_MODEL`; `EDITORIAL_AI_PROVIDER=mock|off` switches to a test
  double or disables it.

Either way the answer is parsed, fact-checked and saved as an **AI_ASSISTED
draft** with its context (sheet, gaps, model's stated limitations, check
result). It is never published automatically; publishing it requires the
reviewer's confirmation and a passing fact check.

**Front page.** Featured stories, driver spotlight, race of the week, this week
in history, photo feature, season retrospectives, championship features and
rivalries. Each takes an administrator's **FeatureSlot** first and otherwise
fills itself from the archive; a module with nothing to show is omitted.

**Tests.** `src/editorial/editorial.test.ts` and `ai/ai.test.ts` (pure:
sections, tokens, fact checker, prompt and parsing, template drafter, fact
sheets, image identification, credits); `src/editorial/editorial.dbtest.ts`
(bios, recaps, summaries, team and track histories, articles, date gating,
token rendering, publication refused on contradictions, revision restore,
review flags after a results change, media, drafts in template and mock-model
modes, timeline and divergence privacy); `e2e/phase4.spec.ts`.

## 11. Canon management and archive population (Phase 5)

### 11.1 Inspection findings (before Phase 5)

The real archive database was empty (no seasons, races, people, teams, tracks,
points systems, documents or ledger entries; one premier series). Phases 1–4
already provided, and Phase 5 reuses rather than duplicates:

| Need | Existing piece reused |
|---|---|
| Private record of what differs | Divergence ledger (`DivergenceNote`), `canonStatus` flags |
| Data entry | Race/result editors, the Phase 3 import (dry run, approval, rollback) |
| Historical consistency at import | Import planner's HISTORICAL_INCONSISTENCY warnings |
| Standings and champions | Statistics engine, `verifyStats` |
| Unknown vs zero, start rules, relief drivers | Engine definitions (§6.2) — unchanged |
| Protecting finished seasons | Season lock with mandatory unlock reason |
| Audit | `audited()` ChangeSets with reasons |
| Texts that go out of date | Phase 4 review flags (`ContentReviewFlag`, `needsReview`) |

Gaps found and closed in Phase 5: no per-season plan or workflow; no
cross-season continuity checker (the import checks only the rows it imports);
no decision status, links or impact tracing on ledger entries; no way to
document an intended exception; no research references; no completion
dashboard; no established debut season or manufacturer participation years.

### 11.2 Season stages

A season's stage is **computed from its records** (`src/canon/stages.ts`), never
set by hand:

| Stage | When |
|---|---|
| Not started | No plan, research, races or entries for the year |
| Researching | Research references or data exist, but no plan; or a plan with nothing decided |
| Canon planning | A draft plan with standings or items |
| Data entry | Canon approved; points system, schedule, linked entries or published results incomplete |
| Verification | Data entered; standings not verified, champion not matching canon, or continuity not clean |
| Editorial completion | Verified; season summary, recaps or reviews outstanding — or ready for approval |
| Complete | Approved as complete by an administrator (only possible when every required step is done) |

The twelve checklist steps are canon, points system, schedule, register links,
results, qualifying, race-day details, standings verified, champion verified,
editorial, continuity checked and approval. Qualifying and race-day details are
shown but never block completion: an unknown qualifying order stays unknown.
"Continuity checked" means the latest recorded check covering the year is newer
than the season's last race or entry change and has no unexcepted errors for it.
"Standings verified" uses `verifyStats`; "champion verified" compares the
engine's final standings with the approved plan's 1st and 2nd places, and needs
the season record marked Complete so the title is credited.

### 11.3 Continuity checker

`src/canon/continuity.ts` is pure: `loadWorld` reads the premier-series archive
and `checkContinuity` returns findings `{key, code, level, year, message, refs}`.
Rules (level): driver before birth / after death (error), unusual age
(warning), start before established debut (error), established debut with no
start once that season is fully published (warning), start after a recorded
retirement without a comeback (warning), team before formation / after closure
(error), no ownership covering a raced season (warning), ownership after the
owner's death (warning), track before opening / after closing (error), layout
of another track (error) or outside its years (warning), manufacturer outside
its participation years (error) or with none established (info), car model of
another make (error) or outside its years (warning), calculated champion or
runner-up differing from approved canon (error), other planned positions
(warning), planned driver not eligible that season (error), approved champion
with no starts in published results (error), points-race count differing from
the plan (warning), race dated outside its season or after the universe date
(error), sequence disagreeing with dates (warning), driver starting two races
the same day (warning), undated race (info), missing points system (warning),
season system differing from the plan (warning), points-system change (info),
completed race without results / unpublished results / no qualifying (info),
published text needing review (warning), proposed decision affecting a season
(warning), unreviewed canon classification (info), invented record with no
approved decision explaining it (error), altered record with none (warning),
proposed storyline used in a season (warning), and an approved open storyline
that the next season's plan does not address (warning).

The checker never changes data. A finding is resolved by correcting the record
through its own (audited) page, or by an **approved exception** with a reason
(optionally citing an approved decision). Finding keys are built from the rule,
year and record ids only, so an exception keeps matching on later runs.
Approving canon is refused while a planned driver is ineligible, unless that
finding has an exception.

### 11.4 Decisions and impact

Ledger entries are proposals until approved; imported entries arrive as
proposals (entries existing before Phase 5 were migrated as approved). Approve,
reject (with a reason) and reopen are audited. Only approved decisions can
start a timeline event. The impact view lists the seasons a decision affects
(its year, `affectedYears`, linked seasons and races) with their plan and
standings state, record-book entries involved, and every biography, summary,
recap, history and article tied to an affected season or linked record. "Flag
for review" raises Phase 4 review flags on the published ones; no text is
edited and no consequence is invented.

### 11.5 Import integration

After an import's dry-run recalculation, the calculated champion and runner-up
of each season it touches are compared with approved canon (warning — expected
while a season is partly entered), and importing into a season approved as
complete is an error until its completion is reopened.

### 11.6 The season-population workflow

1. **Canon** — Admin → Archive Completion → the year. Start the plan: points
   races, points system, a brief, private working notes; planned final
   standings (1st = champion, 2nd = runner-up; undecided places stay blank);
   drivers, teams, makes, tracks, storylines, rivalries, events and changes as
   plan items. Record or link the alternate-history decisions involved and
   approve them. Attach research. Approve the canon.
2. **Points system** — create it if new; assign it on the season record.
3. **Schedule** — create the season record (this is when the year becomes
   public), then its races, via the race editor or an import.
4. **Register** — drivers (with established debut), teams (formation, owners),
   makes (participation years), tracks (opening, configurations).
5. **Results** — import or enter; publish each race.
6. **Qualifying** and 7. **race-day details** — as far as they are known.
8. **Standings** — rebuilt automatically; check *verify* on the Statistics
   Engine page.
9. **Champion** — the workspace compares canon with the calculation; mark the
   season record Complete.
10. **Editorial** — season summary and a recap per race; resolve review flags.
11. **Continuity** — record a check of the year; correct records or document
    exceptions until no errors remain.
12. **Approve** — "Approve as complete", optionally locking the season record.

Reopening approved canon or a completed season needs a reason; unlocking the
season stays a separate, reasoned decision on the season record.

### 11.7 Universe rules and carrying canon forward (Phase 5.1)

The administrator's universe rules (`docs/canon/README.md`) are enforced where
software can enforce them:

- **Real first; invented only with a reason.** A person, team or track marked
  *invented* (no real counterpart) or *altered* must be linked to an approved
  alternate-history decision, or the checker reports it.
- **Canon carries forward.** Each season workspace has a *Carried In & Carried
  Forward* section. It shows:
  - the approved decisions and open storylines the season inherits, and
    whether its plan addresses them;
  - those it hands on;
  - the later seasons in which its planned people, teams, makes and tracks
    appear.

  These are the places a change to this season may need to be reflected.
- **Rivalries and news are storylines** (Admin → Storylines & Rivalries). A
  storyline has a span of years and linked records with roles (rival, owner,
  crew chief…). Its beats are each tied to the race, text, timeline event or
  decision that documents them.
- **Identify, never invent.** When an approved storyline is still open after
  its latest beat, the checker reports the next planned season that does not
  address it. Nothing is written for the administrator: the next development
  is a beat or plan item they enter. Decision impact pages list the storylines
  a decision touches.

Canon working papers (research summaries, proposals, and recommendations
awaiting approval) live in `docs/canon/`.

### 11.8 Scripted population of an approved season (the 1949 pilot)

An approved season can be entered from files in `docs/canon/<year>/` by
scripts that call the same domain services as the admin screens, so every
step is an audited change set. Each script has a check-only mode (the
default) and `--commit`, refuses to run twice, and resolves every reference
before writing anything.

| Script | Step | Writes |
|---|---|---|
| `scripts/canon-1949-enter.ts` | 2–9 | points system, season bundle through the import pipeline, D1, season plan and its approval |
| `scripts/canon-1949-storylines.ts` | storylines | approved storylines, their links (existing records only) and race-documented beats |
| `scripts/canon-1949-editorial.ts` | 10 | news items, race recaps and the season summary as **drafts**; prints the fact check for each |

Editorial drafts are Markdown files (`docs/canon/1949/editorial/`): front
matter, `<!-- section: key -->` blocks, then a `<!-- review -->` part with
the claim-by-claim sources and the sentences that are narrative rather than
sourced. The review part is never loaded. Publishing stays a manual review
step in the editorial desk; "Approve as complete" and locking stay separate
decisions.

Before a season's counts are quoted, reconcile them against the records
(`docs/canon/1949/start-count.md`): the import stores a classified finish
with no status as FINISHED / "Running" (`src/import/apply.ts`), which can
overstate cars running at the finish when statuses are unknown (proposal
P-3, awaiting approval).

## 12. Roadmap

| Phase | Scope |
|---|---|
| 1 | Foundation: scaffold, full canonical schema + migrations, audited write layer, auth, design system, navigation, data-driven homepage, admin dashboard with management of series, seasons, points systems, tracks, people, teams, manufacturers, races, content (recap/summary/bio editor), divergence notes and change history. |
| 2 | **Done.** Results grid, race-day editors (weather, delays, cautions, red flags, pole, fastest lap, completeness), composite points systems, adjustments, statistics engine with derived tables, automatic recalculation, rebuild/verify, standings, record book, statistics on race, season, driver, track, team and manufacturer pages, hand-verified engine tests. |
| 3 | **Done.** CSV/JSON import of every record type and whole seasons: templates, column mapping, entity matching with manual confirmation, validation (errors vs warnings), full dry run with statistics impact, conflict comparison and skip/update decisions, approval with reason, audited commit with rebuild + verification, import history, error reports, rollback. |
| 4 | **Done.** Editorial system: sectioned biographies, recaps, season summaries, team/track/manufacturer histories; live statistic tokens; fact checker that blocks contradictions; review flags when results change; news archive with dateline gating; media library; historical timeline; AI-assisted drafting with mandatory approval; front-page features. |
| 5 | **Done.** Canon management: season plans and approval, computed season stages, cross-season continuity checker with exceptions, decision management with impact tracing, research references, archive completion dashboard, import checks against canon. |
| 6 | Population of the archive, one approved season at a time, starting with the pilot season. |
| 7 | Record progression, full-text search; draft ChangeSets and shadow impact diffs; performance, deployment. (Driver comparison: done, §14.5.) |
| 1987–1991 | **Done, schedules and planning only.** Multi-series archive, the Grand National Series, Texas World Speedway, series-aware Record Book, driver comparisons, real-life reference data, the 1987–1991 article cleanup (§14). Results for these seasons are still to be simulated and approved. |
| Sim | **Initial implementation.** Simulation Center (§13): run and job models, season-specific ratings for drivers, teams, makes and track layouts, era framework, driver relationships, deterministic race engine, season simulator scored by the statistics engine, background processing, run history and reproduction, consequence review. World simulation is planned, not built. |

## 13. Simulation Center

An admin-only research tool that simulates races and seasons from the
archive's own records. **A simulation is not history until it is
approved.** Its output is stored in its own tables and reaches no public page
or statistic while it is under review. Approving a simulation of an archive
race makes it canon (the owner's rule, 2026-12-21): its results are entered in
the archive and published (§13.2a). Consequences it proposes for other records
are still reviewed one by one.

### 13.1 Inspection findings (before the Simulation Center)

What already existed and is reused, not duplicated:

| Existing | Used for |
|---|---|
| `requireAdmin()` and `handleForm` / `handleCommand` | Every simulation page and server action. |
| `audited()` ChangeSets (`src/domain/audit.ts`) | Every simulation write: ratings, eras, relationships, runs, decisions, consequence approval. `rebuildStats` is set only when an approved run is entered in the archive (§13.2a). |
| Statistics engine `computeAll` (`src/stats`) | Scores simulated races **in memory**: points, owner points, standings, validation issues. No second points implementation. |
| Points systems and season/plan points | The simulation's points rules (chosen, the season's, or the approved plan's). |
| Universe clock (`universeOf`) | No rating, era, relationship or run may be dated after the universe's current year. |
| Season plans, locks, completion (§11) | Conflicts that block or warn on consequence approval. |
| Decisions & Divergence (§7, §11.4) | Archive-level consequences become PROPOSED decisions there; the canon workflow takes over. |
| Research references (§11) | Documented ratings and researched relationships cite them (new `driverRelationshipId` link). |
| Storylines (§11.7) | Team and owner rivalries (organizational, not personal) stay there. |

Missing before: any rating of drivers, teams, makes or tracks; any notion of a
run, seed or job; relationships between drivers as structured data; a queue
for long work. No schema conflict: everything is additive (one migration,
`20261221062211_simulation_center`, with CHECK constraints for rating ranges,
periods, one-subject-per-rating, era spans, relationship ranges and job
progress). No existing table, route or test changed behavior.

### 13.2 Separation from the archive

- Simulation tables: `SimulationRun`, `SimulationJob`, `SimulationResult`,
  `SimulationEvent`, `ConsequenceProposal`, `SimRating`, `SimEra`,
  `DriverRelationship`, `DriverRelationshipEvent`. The statistics engine never
  reads them; no public route queries them.
- Loading a run (`src/simulation/load.ts`) is read-only and reads an archive
  race's **configuration** (track, layout, laps, entry list, documented
  weather) — never its results.
- Status flow: Draft → Running → Completed / Failed → Awaiting review →
  Approved / Rejected → Archived. Approving a run of archive races enters it
  in the archive (§13.2a); approving a run with its own participant list or a
  custom race enters nothing (there is no race record to enter it in).
- Runs are never deleted (no delete path exists); they can be archived.
  Archiving an entered run does not take its results out of the archive.
- Database tests fingerprint the archive tables and confirm a queued, run and
  rejected simulation, and an approved custom-field run, leave them and the
  stored statistics unchanged.

### 13.2a Approved simulations become canon

`src/domain/sim-apply.ts`. When a run of archive races (each race's own entry
list, cars keyed `e<entryId>`) is approved, the same audited transaction:

- replaces each race's results with the simulated ones: finish, start and
  qualifying positions, simulated qualifying speed, laps, laps led, outcome
  and status. Prize money, qualifying times, fastest lap, average speed and
  duration are cleared: the simulation does not produce them, and the
  replaced values would describe a race that no longer happened;
- replaces the race's lap leaders (`LeadSegment`) and cautions (`Caution`,
  with the drivers involved), and sets pole, most laps led, lead changes,
  leaders, cautions, laps, distance and margin (from the second-place
  interval);
- marks the race `COMPLETED`, results `PUBLISHED`, canon `ALTERED` (an
  `INVENTED` race stays `INVENTED`), with no public label;
- validates every race with `analyzeOneRace` (any error rolls everything back),
  rebuilds the statistics, and flags published writing that depended on the
  changed records for review (`flagStaleContent`) — nothing is rewritten;
- gives a season without a points system the one the run was scored with, so
  the public standings match the simulation (a system already set is kept;
  `scripts/sim-points-enter.ts` caught up runs approved before this);
- records `SimulationRun.appliedAt` / `appliedById`, so a run enters once.

Every replaced value stays in the ChangeSet's history. Locked seasons refuse
the approval, leaving the run awaiting review. Runs approved before approval
entered results have an "Add to the archive" button that does the same.
Weather, red flags, relief drivers and points adjustments are kept.

When every race of a season has its results after an entry, the season is
marked `COMPLETE` in the same transaction, so its champion is decided.

### 13.2a-i Fatal accidents

The owner asked (2026-12-22) for driver deaths in the simulator: rare, as in
the sport's history. A crash that ends a driver's day is fatal with the chance
`fatalAccidentChance(year, crashSeverity, lengthMiles)` (`src/simulation/race.ts`):
about 1.1% of such crashes in the 1950s, falling by era to 0.03% after 2000,
higher at faster tracks and in eras with a higher accident severity. The roll
uses its own random stream (`injury`), so it never changes the rest of the
race. The car's status is "Fatal accident" and a `FATALITY` event
(classification `SAFETY`) follows the crash; intent is never implied. Model
`sim-1.3.0`.

In a season run the driver's car takes no part in the later races
(`RaceSimResult.absent`); the loader also leaves out entries of drivers whose
recorded death date is before the race. The run page warns before approval.
When the run enters the archive, the driver's death date and place (the
race's date and track) go on the person record (replacing any date on file,
which stays in the change history), the later entries become did not start,
and the newsroom reports it plainly (no tributes, no feelings, no pronouns): a
line in the race report and recap, and a Driver News notice with career
figures as live tokens.

The driver is then out of later seasons too (the owner's rule, 2026-12-22;
`src/domain/death.ts`): every entry in a later race whose results are not
published is withdrawn, with a note, in the same transaction; the driver's
relationships end with that season; the silly season skips the driver; and
entry lists (the results editor and lineup changes) refuse the driver for a
race after the death. Later races whose results are already published are
not changed: the run page names them, to be simulated again.

A withdrawn car is the earlier driver's withdrawal, not the car's: when the
silly season seats another driver in it (SEAT or SWAP), the entry races again
and the withdrawal note is dropped (`rejoinData`). Before 2026-12-24 such an
entry stayed withdrawn, so the new driver was never simulated (the owner's
Darrell Waltrip in Junior Johnson's 1973 car). The Season Simulator lists any
season with such entries and puts them back with one button
(`restoreWithdrawnEntries`, audited); races with published results then need
the season simulated again.

### 13.2a-i-b Safety evolves through the universe's own accidents; retirements

The owner asked (2026-12-22) for more deaths in the 1950s, for safety to
evolve through the sport and its deaths, for drivers to retire, and to
approve all of it.

- **Rate** (`fatalAccidentChance`, model sim-1.4.0): the era's base with no
  safety measures (1950s: about one fatal accident in 16 races on the real
  1949 entry lists) times the product of the **adopted** measures in force.
- **Measures** (`src/simulation/safety.ts`): the kinds the sport really
  adopted (roll bars, belts, helmets, guardrails, harness, roll cages, fire
  suits, fuel cells, window nets, extinguishers, full-face helmets, roof
  flaps, head-and-neck restraints, energy-absorbing barriers), each with the
  first season the technology allows and its effect. A fatal accident in a
  run proposes the next measure not adopted or pending (SAFETY_MEASURE, from
  the next season). Approving it records a `SafetyMeasure` and publishes a
  RULE_CHANGE article; later snapshots carry the adopted measures. The
  Safety page lists them and lets the owner propose one by hand.
- **Deaths are approved explicitly**: approving a run with a fatal accident
  needs "I approve the death of …" ticked.
- **Retirements**: the silly season proposes them (DRIVER_RETIREMENT,
  lineup RETIRE) for drivers the real lineup still has racing, by age (none
  under 36), form and wins, at most six an offseason; the owner can also
  propose one. Approval sets `Person.retiredAfterYear`, withdraws the driver
  from every later race still to be run, ends the driver's relationships,
  refuses new entries, and publishes a retirement article. Nothing happens
  before approval.

### 13.2a-i-c Team owners sell or close teams

The owner asked (2026-12-22) for team owners selling or closing teams.
The silly season (step 6, `teamChangeChance`) considers each team the real
next lineup still has racing: one whose principal owners have all died
(90%), a struggling team (form under 35 with a regular season's starts), or
an owner aged 65 or more. At most four an offseason.

- **Sale** (TEAM_SALE, lineup SELL): to a real person already in the sport,
  never an invented one: the team's own driver in form (and not owning
  another team) or an owner whose team did well. Approval ends the current
  ownerships with the season, starts the buyer's with the next one, gives
  the buyer the OWNER role, and keeps the team's entries.
- **Closure** (TEAM_CLOSURE, lineup CLOSE), when there is no buyer or the
  dice say so: approval sets `Team.closedAfterYear` (the real `closedYear`
  stays research), ends the ownerships, withdraws the team from every later
  race still to be run, and refuses new entries for it.

Both can also be proposed by hand on the Silly Season page, and an approved
one publishes a TEAM_NEWS article.

### 13.2a-i-d Sponsors

The owner asked (2026-12-22) for sponsors leaving or joining teams, with
sponsors from a register and a small effect on performance.

- **Register** (`Sponsor`, admin page Simulation Center → Sponsors): real
  companies only, each with a first (and optional last) year as a team
  sponsor. "Add the starter list" adds ten hand-checked sponsors
  (`STARTER_SPONSORS`, 1972–1988) and, at the owner's request (2026-12-23),
  about 640 more that Wikipedia's NASCAR season, team and driver articles name
  as a car's sponsor (`RESEARCHED_SPONSORS`, from
  `src/simulation/data/sponsors-researched.json`; each keeps the earliest year
  found and the sentences it came from). All are PROPOSED; one the owner adds
  is APPROVED. "Approve all proposed" approves every proposed sponsor in one
  recorded change. The page shows 300 at a time, with a name search and a
  status filter. The simulator only uses APPROVED sponsors within their years.
  How the list was built, and why other sources were not used, is in
  `scripts/research/sponsors/README.md`.
- **Silly season** (step 7, `sponsorLeaveChance`): a sponsor leaves a
  struggling team, a long deal, or when its years end; an approved sponsor
  backing no team joins a team that did well. At most four an offseason.
  Kind SPONSORSHIP, lineup SPONSOR_JOIN / SPONSOR_LEAVE; also as an own move.
- **Approved** (`joinSponsor` / `leaveSponsor`): a `TeamSponsorship` row
  starts or ends (one team per sponsor at a time); the sponsor's name goes on,
  or comes off, the team's entries in later races whose results are not
  published; a TEAM_NEWS article is published.
- **Effect** (`sponsorEquipmentDelta`, applied in `loadRun`): +3 team
  equipment per sponsor joined in this universe while it stays; −3 for two
  seasons after one left in this universe, unless another is active; capped
  at ±5. Recorded in the snapshot notes.

### 13.2a-i-e Manufacturers entering or leaving (factory programs)

The owner asked (2026-12-22) for manufacturers entering or leaving the sport.
In this universe a make enters or leaves through its factory program
(`ManufacturerChange`, ENTER / WITHDRAW from a season; the latest change up to
a season is the make's state, none = as in history). From 1951 (`FACTORY_ERA`)
the silly season (step 8, at most two an offseason) proposes:

- **Withdraw:** a make with a factory program in this universe after a poor
  season, an established make with a winless, poor season, or a make whose
  `lastYear` in the register has passed. Its teams keep their cars.
- **Enter:** a make winning without a program, a withdrawn make returning
  after two seasons, or a real make that did not race, only when its
  register years (set on the manufacturer page) cover the season: it signs a
  team that did well, whose cars in later unpublished races switch to the make.

Kind MANUFACTURER_CHANGE, lineup MAKE_ENTER / MAKE_WITHDRAW; also as own
moves. Approved: the change is recorded, a MANUFACTURER_NEWS article is
published, and in later simulations (`factoryDeltas` in `loadRun`) the make's
engine performance and strength move ±4 and reliability ±3. Admin page:
Simulation Center → Factory Programs.

### 13.2a-i-f Ripple effects of a death

The owner asked (2026-12-22) that a death carry its butterfly effect to the
people connected to the driver; their example was Lee Petty dying in 1956,
and what that means for Richard and Maurice Petty and Petty Enterprises.

- **Family register** (`PersonLink`: PARENT_OF / SIBLING_OF / SPOUSE_OF,
  PROPOSED / APPROVED / REJECTED): documented connections between real
  people. "Add documented racing families" adds `STARTER_FAMILY_LINKS` (where
  both people are in the register) as PROPOSED; a link the owner adds is
  APPROVED. Only approved links are followed.
- **Questions** (`RippleQuestion`): when an approved run records a death
  (`applyRunInTx`), `raiseDeathRipples` asks one question for each team the
  driver owned that season, and one for each living relative (`deathRipples`):
  - a team, for the next season: a relative takes it over (SELL), it closes
    (CLOSE), or nothing here (left to the Silly Season);
  - a relative already racing, for the next season: as in history, steps away
    for that season (SIT_OUT, if entered), or retires (RETIRE);
  - a relative not yet racing, for the season of their first entry (or the
    next season if none): as in history, debut delayed (SIT_OUT), or never
    races (RETIRE).
- **Deciding** (`decideRipple`, Simulation Center → Ripple Effects): the
  chosen option's change is created as a proposal and approved at once (so
  its news is published); "as in history" changes nothing. A run cannot be
  approved into the archive while a question for one of its seasons is
  open, and the Silly Season page lists those for the next season.
  "Look for ripple effects of deaths" raises any missing questions for deaths
  already in the archive (for links added after the death).

### 13.2a-i-g Rule changes and tracks joining or leaving

The owner asked (2026-12-22) for rule changes and new tracks entering the
sport. Proposals from the silly season (steps 9 and 10) and own moves; kinds
RULE_CHANGE and TRACK_CHANGE; each approved one publishes a news article
(RULE_CHANGE / TRACK_NEWS). Admin page: Simulation Center → Rules & Schedule.

- **Engine limit** (RULE_MAKE_LIMIT, `RuleChange` MAKE_LIMIT): a make that won
  at least half the season's races (5+) may be limited for the next season
  (50%): engine performance −5, strength −3 in simulations that season.
- **Parity** (RULE_PARITY): a team that won 40%+ (5+) may bring parity rules
  (35%, not within three seasons of the last): the era's equipment weight
  −5 from then on (floor 10).
- **Points system** (RULE_POINTS, own move only): every season from the
  given one that is unlocked and has no results gets the points system.
- **Track leaves** (TRACK_LEAVE, `ScheduleChange` LEAVE): a track where a
  driver died that season (40%) or that the register says closed: its races
  in the next season are cancelled (not held in this universe).
- **Track joins** (TRACK_JOIN, `ScheduleChange` JOIN): a real track that held
  a race in the last five seasons (12%), or that the register says is open and
  that the real schedule has within five years (10%): a race is added (same
  day of the year as its reference race, moved off taken days; its laps and
  name), entered with the field of the race before it.

Schedule changes are only made to a season with no results and not locked;
the season's races are renumbered by date.

### 13.2a-i-i Teams switching makes

The owner asked (2026-12-23) for teams switching manufacturers. Silly season
step 12 (kind MANUFACTURER_CHANGE, lineup TEAM_MAKE_SWITCH; it runs before
the crew chief step): a team whose make's factory withdrew in this universe
(30%), or a team with form under 40 while another make's form was 8+ points
better (12%), may switch to the make with the best form that raced, is in
the register's years and has not withdrawn. At most three; a team a factory
signs is left out. Also an own move (Team and Manufacturer).
Approved: a `TeamMakeSwitch` row (one per team and season); the team's
entries in races still to be run (not withdrawn) switch to the make, with
the car model the make's other cars in that race run most (else none); a
MANUFACTURER_NEWS article is published. Simulations use the new make's
ratings through the entries. Listed on Simulation Center → Factory Programs.

### 13.2a-i-h Crew chiefs moving between teams

The owner asked (2026-12-22) for crew chiefs moving between teams, with a
crew chief register plus suggested pairings, and a small effect on results.

- **Register** (`CrewChiefTenure`): a real crew chief with a team from
  `startYear` to `endYear`. Simulation Center → Crew Chiefs. "Add the
  crew chiefs" adds the people of `STARTER_CREW_CHIEFS`
  (`data/crew-chiefs.json`; see `scripts/research/crew-chiefs`) to the people
  register, with no team. Any job can be changed unless an approved proposal
  made or ended it. `scripts/crew-chiefs-pool.ts` (every deploy, but only rows
  still as the old starter list made them) took the real-life teams out.
  Pairings the owner adds are approved.
- **Hiring** (owner's rule, 2026-12-24: nobody has a team or a start from
  real life; `src/simulation/crew-chief-hiring.ts`): crew chiefs are a pool;
  the list's first real year says only when someone is old enough to be hired
  (it is not shown). Season by season, teams entering 25%+ of the races with a
  car and no crew chief hire, best form first, by the crew chief's rating here
  plus luck. Jobs end after poor seasons (`chiefLeaveChance`), when the team
  stops, on death, when he drives most races himself, or on retirement (from
  25 seasons). `proposeHirings` runs it from the first season to the one after
  the last with results, around approved jobs, and stores `hired` rows as
  PROPOSED, replacing those still proposed. Run by the Crew Chiefs page button
  and by every silly season. "Approve all proposed" drops those that no longer
  fit. Rejected pairings are not proposed again.
- **Careers** are only the seasons already run, worked out from published
  results (`chiefCareers`); a job without an end lasts until the team closes
  or enters no more cars. Crew chiefs of one team share out its car numbers.
- **Silly season step 11** (kind CREW_CHIEF_CHANGE, lineup CREW_CHIEF_MOVE):
  an approved crew chief may leave his team after a poor season (form < 30:
  25%, < 40: 12%; 8+ seasons: 4%), 40% of those hired by the best team (form
  55+) with none on record. At most three. One who starts with the next season
  is left alone. Own move on the Silly Season page.
- **Approved:** the old pairing ends (`endedByProposalId`, `realEndYear`
  keeps the register's end), a new one starts (`proposalId`); the crew chief
  on the teams' entries in later unpublished races follows. A news article
  (TEAM_NEWS) is published.
- **Effect:** a crew chief's rating is the top-five share of his teams' cars
  in this universe's published results over the three seasons before
  (10+ starts): round((share − 0.2) × 15), −3 to +4 preparation points. A
  team he joined gains what he brought: his rating without his results with
  that team, so it fades within three seasons.

### 13.2a-ii Storylines and rivalries in the simulator

The owner asked (2026-12-22) for the Storylines & Rivalries editor and the
driver relationships to be connected to the simulations:

- **Into a run.** The snapshot carries the approved storylines open in the
  season that link drivers of the run (`SimulationSnapshot.storylines`). A
  rivalry storyline makes its drivers rivals in the race model; where a
  relationship record in force covers the pair, the record is used, otherwise
  the pair races as a rivalry with unknown intensity, tension and respect
  (`storylineRivalries`, id `storyline:<id>`), noted in the run's assumptions.
  A relationship record's `storylineId` travels with it.
- **Out of a run.** For each such storyline the run proposes one
  `STORYLINE_BEAT` consequence: its drivers' results (a race, or the season's
  starts, wins, top fives and final place), who finished ahead, and any
  contact between them, never motives. Contact between the drivers of a
  storyline rivalry with no record proposes creating that record (linked to
  the storyline) with the tension raised, instead of a tension change.
  Approving a beat (after the run is approved) adds it to the storyline,
  documented by the race recap or the season recap.
- **Newsroom.** Rivalry storylines count as rivalries for rivalry stories.
- **Pages.** A storyline shows what the simulator does with it (pairs,
  their records, a link to add a record) and what simulations proposed; a run
  lists the storylines and relationships it used.

### 13.2a-iii Storylines formed by simulations

The owner asked (2026-12-22) for storylines to form automatically from
season and race simulations. When an approved run enters the archive (after
the newsroom), `src/domain/sim-storylines.ts` creates, from the archive's
facts and the run's events (`src/simulation/storyline-form.ts` decides):

- a driver's **breakthrough**: a first career win after 5+ earlier starts, or
  the first of 2+ wins in the season (in the archive's first season every
  win is a first, so one alone is not a thread);
- a driver's **first championship** (complete season);
- a **title fight** decided by ≤ 3% of the champion's points (or 5);
- a **dominant season**: 3+ wins and at least 40% of the races;
- **on-track rivals** not yet on record (rivalry storyline or relationship):
  2+ hard contacts or 3+ first-and-second finishes with both leading laps in
  a season; in a single race, a collision between two drivers in the top five.

Each is a **PROPOSED** storyline (not canon until approved: rules 4 and 8),
with its drivers, season and races linked and its first beat documented by
the newsroom's race report or season recap, in one ChangeSet. `autoKey`
keeps it from forming twice, and a rejected one never forms again. When a
season (or race) is simulated again, proposals formed by an earlier run that
nobody acted on (still proposed, not edited, no beats added) are withdrawn.
Once approved, a storyline is followed by later simulations
(§13.2a-ii). The run page lists what it formed and can look again.

### 13.2a-iv Storylines in the public news

The owner asked (2026-12-22) for storylines to appear in the news on the
public site. An **approved** storyline has one feature article (key
`storyline:<id>`, category FEATURE, tags `storyline` and `rivalry`), written
by the built-in writer (`src/editorial/storyline-news.ts`) from its summary
and its beats in order, linked to what the storyline links (drivers, teams,
tracks, makes, races, seasons) and dated by its latest beat.
`src/domain/storyline-news.ts` rewrites it after every change to the
storyline (decision, edit, link, beat, an approved STORYLINE_BEAT proposal),
publishes it when it passes the fact check (else keeps a draft), and
unpublishes it when the storyline is rejected, reopened or deleted. Notes
and decision notes are never used; wording meant for administrators ("an
on-track rivalry only…", "a simulated racing incident") is left out. The
storyline list has a button that writes the articles of storylines approved
before this existed.

### 13.2b The newsroom

Once an approved run is in the archive, `src/domain/sim-news.ts` writes it up
(the owner's choice, 2026-12-22: written by the built-in writer, published
automatically). `src/editorial/sim-news.ts` (pure) writes, for every race:

- the race recap (the race's own `RACE_RECAP`: preview, the race, key
  moments, final laps, the winner, championship);
- a race report (`ARTICLE`, Race Report, dated the race day);
- a first-win story when the winner had never won before (Driver News);
- a points-lead story when the championship lead changes (not after the last
  race);
- a rivalry story when an **approved, active** rivalry (rivalry, respectful
  rivalry, feud, competitive tension) met on track — contact between the two,
  or both in the top five. Contact is described as contact, never as intent;

and, once every race of the season has results, the season recap
(`SEASON_SUMMARY`) and, when the season is complete, the champion's story.

Everything comes from the archive's facts: no quotes, motives, feelings or
pronouns. Counts the archive keeps (cautions, lead changes, season wins) are
live tokens. Each document is fact-checked (`analyzeDocument`) and published
only with no errors; otherwise it stays a draft and is named in
`SimulationRun.articlesNote`. Each document is its own ChangeSet, so one
problem never holds back the rest or undoes the approval. A document is found
again by its key (`aiContext.articleKey`), so writing again revises it;
generated articles of the same race that a later run no longer supports are
unpublished. Earlier drafts are superseded (kept in the history). The run page
lists the articles and can write them again.

### 13.3 Code layout

```
src/simulation/   pure engine (no React, no database):
  rng.ts            seeded generator (cyrb128 → sfc32), per-stage forks, stableStringify
  attributes.ts     attribute catalog, ratingsForYear, rating validation
  era.ts            era settings catalog, resolveEra (unknown → default + assumption)
  relationships.ts  relationships in force for a season and their bounded effect
  race.ts           one race: field setting, lap loop, incidents, classification
  points.ts         scores simulated races with src/stats computeAll
  consequences.ts   proposals derived from results (suggestions only)
  run.ts            orchestration, carry-over between races, report, validation
  config.ts         configuration schemas;  load.ts  read-only snapshot builder
  types.ts          MODEL_VERSION and engine types
src/domain/simulation.ts     runs, queue, jobs, review transitions
src/domain/sim-config.ts     ratings and eras
src/domain/relationships.ts  relationships and their events
src/domain/consequences.ts   consequence review, conflicts, application
src/app/admin/simulation/    admin pages and server actions
scripts/sim-worker.ts        optional separate worker process
```

### 13.4 Determinism and reproducibility

A run stores its configuration, the **input snapshot** (every rating, era
setting, track attribute, condition, entry and relationship the engine read,
copied at queue time), the seed, the model version, and sha256-based checksums
of the inputs and the results. The engine's only randomness is the seeded
generator, forked per race and stage, so the same snapshot, seed and model
version give identical results. "Reproduce exactly" re-runs the stored
snapshot and records whether the result checksum matches; "Re-run with current
data" keeps configuration and seed but rebuilds the snapshot. `MODEL_VERSION`
(`sim-1.2.0`) must be bumped whenever a code change would change a result; a
run from another model version is refused for exact reproduction.

### 13.5 Ratings

Season-specific, 1–100, per subject (driver, team, manufacturer, track
layout). A rating holds from `seasonFrom` until `seasonTo` or the next rating
for the attribute; periods may not overlap. Basis: **Documented** (requires a
research reference), **Estimated** or **Alternate history** (both require an
explanation). Unknown is no row — never zero; the engine uses the neutral 50 and
lists the attribute as an assumption on the car. No rating may begin after the
universe's current year, and the loader ignores ratings that begin after the
simulated season, so later knowledge cannot leak backwards. Ratings change
only by an administrator or by an approved consequence (which ends the previous
period and adds a new one, lasting until the next rating already on file) —
never at random.

**Starting ratings** (`docs/canon/schedules/ratings.json`, all *Estimated*) come
from real results, 1949–1991. For each season a ridge regression over that
season and the four before it (each year back counts half) splits finishing and
starting positions into a driver part and a team part; races where the car broke
or crashed count only through the starting position. Little evidence pulls a
value toward others with as few starts. Nothing from later seasons is used. Raw speed and
equipment are 50 + 12 × the effect in standard deviations of field position. The 12 was chosen by
simulating ten seasons from 1952 to 1991 and comparing the number of winners and the
top drivers' share of wins with the real ones; larger values let one car win
almost everything. So a champion rates about 60, not 95. Qualifying compares
starts with pace; reliability compares mechanical failures with the average
car. A new value is stored only when it moves by 2 or more. Personality
and other attributes stay unknown: results do not show them.

The catalog (`src/simulation/attributes.ts`, shown on Simulation Settings):
driver ability (raw speed, qualifying, racecraft, passing, defense,
consistency, adaptability, conservation), personality (aggression, patience,
confidence, composure, risk tolerance, sportsmanship, leadership,
determination), experience (career, dirt, paved, stock car); team (equipment,
preparation, reliability, finances, development, morale, stability, driver
priority, manufacturer support); manufacturer (engine, reliability, technical,
factory involvement, financial support, strength); track layout (passing
difficulty, roughness, mechanical stress, weather sensitivity, width).
Attributes marked "recorded only" are stored for later models and not read by
`sim-1`.

### 13.6 Relationships

Types: rivalry, respectful rivalry, personal feud, teammates, former
teammates, friends, mentorship, professional respect, competitive tension,
other (named). Fields: drivers A and B, mutual or one-sided (A toward B),
intensity, respect, tension (each 1–100 or unknown), span, status, basis,
notes, optional storyline, research references, and dated events with
tension/respect changes.

A relationship between real people is **never assumed**: a *researched* one
needs at least one attached reference that is verified, single-source or
conflicting before approval; an *alternate-history* one needs an approval
note. Only an approved, active relationship whose span covers the season
reaches the engine, where it multiplies aggression (0.7–1.4) and contact
likelihood (0.4–2.0) in close battles between the two drivers — it makes
contact more or less likely; it never forces it. The simulator itself never
creates or changes a relationship: it proposes, and an administrator decides.

### 13.7 Eras, tracks and conditions

An era is a span of seasons (no overlaps, 1948 to the universe's year) with
optional settings, each with a value, basis and note: how the field was set
(time trial, draw, entry order, points), whether cautions were used, caution
length, weight of equipment versus driver, field spread, mechanical failure
rate, tire wear, pit-stop cost, accident severity, plus documentation-only notes
(vehicles, surfaces, distances, pit procedures, tires and fuel, safety, rules,
strategy, manufacturers, teams). Unknown settings fall back to model defaults
and are listed as assumptions. Track layouts contribute surface and length from
the archive plus their ratings. Race conditions (temperature, rain, track
condition, visibility, wind) are taken from the configuration or the archive's
documented weather; unknown ones are assumed neutral and listed.

The bootstrap enters eight *Estimated* eras (`scripts/eras-enter.ts`) that set
two things. First the mechanical failure rate, because the default broke far too few cars
before the late 1980s: 1949–1959 (210), 1960–1963 (170), 1964–1971 (180),
1972–1979 (95), 1980–1982 (78), 1983–1985 (75), 1986–1988 (68) and 1989–1991 (45). Each value was found by simulating the real schedules and
lineups until about as many cars broke down as in the real results. That
setting runs 1–400; the others marked as scales run 1–100.

Second, *falling off the lead lap* (`fieldGaps`): 9, 8, 8, 6, 4.5, 4.2, 2.6
and 2. In real results about
2 cars finished on the lead lap in 1950–1976 and 3 in the late 1970s, rising to 8 or
9 by 1990, while the default model left 14 to 24. With the setting on, each car draws a day's form:
a mid-field car loses that % of a lap every lap, the best much less and the
worst much more (at most 40%), decided by rated pace and luck together. It has
its own random stream and is off by default, so runs made without it are
unchanged and the model version stays the same.

### 13.8 Race engine (`sim-1`)

1. Resolve each car's pace from driver ratings, team and make ratings, weighted
   by the era's equipment weight and surface experience; reliability from team
   preparation and reliability, make reliability, track stress and era failure
   rate.
2. Set the field by the era's format (time trial uses qualifying ability and
   pace with noise; draw; entry order; points order in a season). A starting
   limit produces did-not-qualify entries. Time trials report a simulated
   speed when the race has a reference pole speed: given on the race form,
   else the fastest published qualifying speed of that race, else of the
   latest earlier race at the same layout (or track). The fastest car runs
   the reference; each other car is slower by 5% per unit of qualifying-score
   gap. The speeds use no random draws, so they change nothing else in the
   race. With no reference, no speeds are shown (an assumption says so).
   Finishing intervals are behind the winner: laps down, and on the lead
   lap simulated seconds from the race-time gap, where an ordinary lap takes
   the track length at the reference pole speed, else an estimated lap for the track's length, surface and year
   (`lap-time.ts`; labelled as an estimate, never shown as a speed). Older runs
   without seconds have them worked out for display by replaying the run.
   Printed as "-.035", "-1.204", "-1 lap", "-3 laps".
3. Lap by lap: lap time from pace, tire wear (reduced by conservation), noise
   (reduced by consistency) and green-flag pit stops; adjacent cars battle,
   passing decided by pace gap, passing and defense, track passing difficulty
   and width, aggression and relationships.
4. Incidents, classified — never labelled intentional: mechanical failure
   (weighted components, some repairable), driver error (spin or crash, from
   consistency, composure, risk and conditions), contact in a close battle
   (from aggression, sportsmanship, relationships) classified as contact or a
   racing incident. Each event records type, lap, drivers, context, effects and
   confidence "SIMULATED". Cautions close up the field when the era uses them;
   heavy rain can stop a race short.
5. Classification by laps completed, running before retired; lap leaders, lead
   changes, cautions; validation (finishing positions 1…n without duplicates,
   laps led adding up to the laps run, no car beyond the race distance, a
   winner, no event classified as intentional, plus the statistics engine's own
   issues); points by the statistics engine.

Car numbers are labels: cars are keyed by entry, so two cars with the same
number race as two cars. The race and season simulators list archive races
whose entry lists repeat a number before a run starts, and the run page flags
repeated numbers in each race (`src/simulation/duplicates.ts`).

The model version is part of every random stream's seed, so moving to
`sim-1.1.0` (qualifying speeds) and `sim-1.2.0` (intervals) each changed the race a given seed produces; runs
made under an earlier version keep their results but cannot be reproduced exactly.
`sim-1.4.1` (2026-12-23) caps a repair's lost laps at the laps the race has
left and never classifies a car with fewer laps completed than laps led: a
leader repaired near the end of a short race could otherwise finish with more
laps led than completed, which the archive refuses, so the season could not be
approved.

Preliminary calibration on a 30-car, 200-lap field: about 15 ms per race; the
strongest car wins roughly half the time; around 11% retirements, three
cautions and five lead changes. These are model outputs, not historical
targets, and need tuning against documented seasons.

### 13.9 Season simulator

Runs a season's non-cancelled races in sequence (optionally the first N) and
scores the whole season once with the statistics engine. Between races it
carries only what is explicitly modeled: confidence (win +3, top five +1,
self-made crash −1.5, decaying 20% per race, within ±10), title pressure in the
last third for the top three within 15% of the leader, and the points order for
fields set by points. The report lists these mechanisms, the points leader by
round, and observations; it compares the simulated champion with the approved
plan's, if any.

### 13.10 Background processing

Queuing creates the run (Draft) and its job in one audited transaction. A
form carries a submission key, so a double submit returns the same run; an
identical active run (same inputs and seed) is refused. Jobs are claimed with
`SELECT … FOR UPDATE SKIP LOCKED`, record a heartbeat and progress after each
race, check a cancellation flag between races, and write all results, events
and proposals plus the Completed status in **one** transaction, so a failure
leaves nothing partial. A failed or cancelled run can be retried. A running job
with no heartbeat for ten minutes is marked failed ("Recover stalled jobs").
Jobs run on the web server after the response (`after()` from `next/server`) or
in `npm run sim:worker`.

### 13.11 Consequence review

Each proposal shows: what happened, why it was proposed, the data that
influenced it, immediate and potential future effects, seasons affected,
records potentially affected, and editorial content to review. Actions:
approve, reject, modify (before a decision), defer, request research; every
one but approve needs a note. Approval requires the proposing simulation to be
approved, is refused when a season is locked, completed or after the universe
date (warnings for approved plans and published results), uses a conditional
update so it cannot happen twice, and is one ChangeSet. What it applies:

- relationship change → a dated relationship event (alternate history);
- new relationship → an approved, active alternate-history relationship;
- rating change → a new rating period (the previous one ends);
- lineup change (team change, retirement, team entry or closure, with a change
  attached: see 13.13) → the entry lists of that season's races still to be run;
- anything else archive-level (title impact, a team change without a lineup
  change…) → a **proposed** decision in Decisions & Divergence. No archive record changes.

`sim-1` proposes only relationship changes, new competitive tension after
repeated contact, respectful rivalries after repeated close duels, and a
championship-impact note when the simulated champion differs from the approved
plan. Administrators can record any kind by hand.

Tension from contact (`incidentTension` in `src/simulation/consequences.ts`)
comes only from what happened on track: a touch 1–2, contact that spun a car
3–6 (by time lost), a collision 8 (one car out) or 12 (both out); ×1.5 when
racing for the lead, ×1.25 for 2nd–5th, ×1.1 for 6th–10th; +2 (+1 for a
touch) in the last fifth of the race. A season's incidents between a pair add
up to at most 30, so a new relationship starts at tension 51–80; the same
bump is the proposed increase for a pair that already has one. Each proposal
lists the incidents and the points each added. Intent is never inferred.
Relationships approved before this scoring (a flat +4 per serious incident,
+2 per touch) are recalculated from their simulation's stored incidents by
`scripts/sim-tension-recalc.ts` (on deploy, audited, at the administrator's
request of December 22, 2026); a value an administrator edited is left alone.

### 13.12 Not built yet (planned)

- Between seasons: manufacturer changes, sponsors and rule changes (driver and
  team moves are in 13.13).
- Simulator-generated storylines and news (the report lists observations only).
- Per-track experience, injuries, in-season equipment development, team
  orders; schedules built outside an existing Season record; batch
  calibration across many seeds.
- Owner standings are labelled by car number and team.

### 13.13 Silly season (between two seasons)

`/admin/simulation/silly-season`. Each season's **real** lineup is loaded as
unreviewed entries: a default, not canon. Once every points race of year N has
results, `src/simulation/silly-season.ts` (pure, seeded) compares each driver's
and team's form in the archive with the same season in reality
(`src/simulation/data/real-seasons.json`: starts, wins, finish scores —
reference only, never shown as canon) and suggests changes to N+1:

1. a ride changed by an earlier approval continues;
2. a driver missing from the real N+1 lineup who beat reality races on;
3. a driver who beat reality trades rides with one who fell short at a stronger
   team (at most eight; never a driver who owns the car);
4. a team that collapsed drops its weakest car, or closes.

Each suggestion is a consequence proposal carrying a lineup change (`SWAP`,
`SEAT`, `ADD`, `SIT_OUT`, `WITHDRAW_TEAM`), and administrators can add their
own, among them `RACES`: how many points races a driver runs, adding or removing
entries spread over the schedule (non-points races are left alone). Approval edits N+1 only, in races with no results, marks the entries
ALTERED and is audited; later seasons are asked about in their own offseason.
Running it again replaces only suggestions nobody has acted on.


## 14. Multiple series and the 1987–1991 expansion

Requested by the administrator on December 26, 2026. The working paper for the
seasons is `docs/canon/expansion-1987-1991/README.md`.

### 14.1 Model

- `Series` already existed. The premier series (`isPremier`) is the Cup Series.
  The **NASCAR Grand National Series** (slug `grand-national`, sort order 1) is
  created by the expansion loader.
- Every `Season` belongs to exactly one series (`@@unique([seriesId, year])`),
  so every race, entry and result does too. No row is shared between series.
- **`RaceWeekend`** (migration `20261226090000_multi_series`) groups the
  separate races of one weekend at one track: a Grand National race on
  Saturday and a Cup race on Sunday. A shared weekend is never a shared race.
  Each race keeps its own entries, so a driver running both has two entries,
  with their own team, number and make. `Race.weekendId` is optional.
- Season plans stay one per year. `SeasonPlanStanding` and `SeasonPlanItem`
  carry an optional `seriesId` (null = premier; migration
  `20261226100000_multi_series_plans`), so each year has a separate Grand
  National championship plan. Partial unique indexes keep premier rows unique.
  Canon approval still turns on the Cup champion.

### 14.2 Statistics by series

- `loadEngineInputs()` loads one engine input per series that has seasons, and
  `computeSeries()` (pure) runs `computeAll()` on each and merges the output.
  The engine cannot see two series at once, so nothing can be added across
  them.
- `StatLine`, `EventAggregate` and `RecordEntry` carry `seriesId`. Premier keys
  are unchanged. Another series' stat-line and event keys are prefixed with
  `<seriesId>|`, so the 1949 archive's stored statistics are identical:
  checked by rebuilding a fresh bootstrap on both codes, with 823 stat lines,
  1,853 record entries and all standings equal.
- Engine version 2.3.0.
- Public pages read one series. Driver, team, manufacturer and track pages show
  a block per series (`DriverStatistics`, `SubjectStatistics`, `?series=gn` on
  track pages). Editorial facts read the premier series.

### 14.3 Public structure

- Cup keeps `/seasons/...`. The Grand National Series is under
  `/grand-national`:
  - a landing page: overview, season selector, schedule with track class and
    shared-weekend links, winners and champions, links to its records;
  - `/grand-national/[year]`, `/standings` and `/races/[slug]`.
  Both series use the shared views in `src/components/public/views/`.
- Record Book: `?series=cup|gn|all`. All Series ranks each series' own figures
  side by side, with a Series column, and never adds them together (`rerank()`
  in `src/lib/series.ts`).
- Navigation: Grand National, Compare.
- Track classes (`src/lib/track-class.ts`): short track under 1 mile,
  intermediate 1 to under 2, superspeedway 2 and over, road courses by shape.
  The project had no classification before.

### 14.4 The 1987–1991 seasons

`scripts/expansion-1987-1991-enter.ts` runs on deploy, once per step:

- the series and the decisions;
- each Cup season: Texas World Speedway on the last Sunday of July; summer
  Talladega moved to the first Sunday of August; Saturday and Monday points
  races moved to Sunday;
- each Grand National season: 26 Saturday races, mostly short tracks;
- shared weekends;
- a draft plan per year.

Cup lineups are the real ones less anyone the universe rules out (dead,
retired, team closed: `src/lib/expansion.ts`). Their seats are listed in the
plan as open, never filled. The Texas World race and the Grand National Series
are approved decisions (the administrator's requirements); every other change
is a proposal. Each season keeps the previous Cup season's points systems: no
new system. Missing venues are research tasks. `scripts/schedules-enter.ts`
now stops at 1986.

**Grand National lineups** (added December 27, 2026, with the same loader).
`real-gn-results.json` holds every real second-series result for 1987–1991,
from DriverAverages.com; it is research, never canon.
`scripts/research/expansion-1987-1991/build-gn-entries.py` writes each race's
lineup into `gn-YYYY.json`:

- A race held in reality takes that race's starting field, with real numbers
  and makes. It is matched by date, or else by the same track within 45 days.
- A race added in this universe takes the season's regulars (35% of the starts
  or more) from the real races either side of its date.
- The source names a team for about a third of the cars. Others take the team
  the same driver ran with the same number that season; otherwise the team stays
  unknown.

The loader enters the lineups into races still open (no results, no entries).
It applies the same exclusions as Cup and lists open seats in the plan's Grand
National section.

**Blake Roberts** is the administrator's fictional driver: Fireball Roberts's
son, of big potential, in every Grand National race from 1989.

- **In the archive:** a Person marked INVENTED, an approved family link to
  Fireball Roberts, and an approved decision.
- **Ratings:** ALTERNATE_HISTORY, rising each season. Raw speed is 47, 51 and
  54 for 1989–1991, where Grand National regulars rate about 43.
- **1989 ride:** the Frank Cicci Racing No. 34 Buick, picked at the
  administrator's request. In reality that car had no settled driver in 1989
  (Jimmy Spencer in 17 races, then Randy LaJoie in 12). It is written into the
  lineup file (`RIDES` in `build-gn-entries.py`). On an archive whose lineups
  were already entered, a loader step hands him the car in races still open.
  The plan lists Spencer's and LaJoie's lost entries as open questions.
- **1990 and 1991:** the administrator kept him at Cicci. In 1990 he keeps
  the No. 34, which again had no settled driver in reality (Jack Sprague,
  Clifford Allison). In 1991 the real team, now Cicci-Welliver Racing, put
  Todd Bodine in the No. 34 full-time, so instead of pushing Bodine out it
  runs a second Buick for Blake, the No. 84 (a number it really used once
  that year). A ride marked `secondCar` displaces nobody.
- **Still open:** his birth date.

**Ratings for Grand National drivers** with no Cup estimate come from
`build-gn-ratings.py`:

- Finishes give raw speed and starts give qualifying, as for Cup.
- The values are put on the Cup scale by a straight line through the drivers
  rated in both series.
- Drivers with fewer than 3 starts stay unknown.

**Cup opportunities.** The silly season (`proposeSillySeason`, step 3b) weighs
each second-series driver's season: form, wins and the final standings. With
6 or more starts (and at least 40% of the races), it calls a season strong
enough when its form, plus 12 for a title, 6 for the top three and 3 for the
top five, and up to 7.5 for wins, passes 55. A champion's case is acted on at
least 60% of the time.

- **Seat:** the driver takes the seat of a struggling Cup driver: form under
  40, below their real season, not the car's owner.
- **Part-time:** when no seat opens, the driver gets a 6-race Cup schedule with
  their Grand National team.
- At most 3 a year. Each is a proposal for approval, and the driver's Grand
  National entries stay.

### 14.5 Comparisons

- `/compare/drivers` (`src/stats/compare.ts`, pure, tested) compares two drivers:
  - Scope: Cup, Grand National or both side by side; career, one season or a
    range.
  - Sections: career, performance, consistency, championships, season by
    season, tracks both raced, teams and makes.
  - Head to head over races both started, with every race listed.
  - Figures come from EntryStat (published results only). Unknown figures
    show how many races they rest on.
- `/compare/real-life` sets archive figures beside real-world reference
  figures. Its picker offers every driver with a counted archive race plus any
  driver with approved real figures, and flags the latter; with none approved
  it says so above the picker:
  - The figures are stored in `HistoricalStatLine`, never in result tables.
  - They are imported in `Admin → Real-Life Reference Data` (preview with
    validation and matching, then audited approval or rejection; history).
  - A line is public only when approved **and** its confidence is VERIFIED or
    SINGLE_SOURCE. Otherwise the page says "Not verified" or "Historical data
    unavailable".
  - The difference column states which side is higher, never which is right.

### 14.6 Article cleanup

`src/domain/article-cleanup.ts` deletes the articles of a span of years. It
touches only `ContentDocument` rows of kind ARTICLE.

- **Year:** the in-universe dateline, or, undated, the attached season or race.
  Anything uncertain is reported and kept.
- **Backup:** each article is copied whole to `ContentBackup` (revisions,
  relations, media links, flags, feature slots, storyline links, and which
  timeline events and beats pointed at it) in the same audited change set,
  which checks that none remain.
- **Run:** `scripts/articles-1987-1991-cleanup.ts` runs once on deploy.
- **Restore:** `Admin → Article Backups` restores a batch.
