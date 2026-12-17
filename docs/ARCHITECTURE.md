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
- **PointsSystem**: `kind` + `rules` JSON validated by Zod.
  **PointsAdjustment**: season, championship (DRIVER/OWNER), person or team +
  car number, optional race, `delta`, mandatory `reason`.
- **Track** → **TrackName** (name history) and **TrackLayout** (length, surface,
  shape, banking, valid years).
- **Race**: season, round (null for non-points events), date + precision, track
  and layout, type, status, `countsForPoints`, `countsForWins`, scheduled/actual
  laps and distance, cautions, lead changes, margin, average speed, duration,
  attendance, purse, weather, optional points-system override.
- **Person** (drivers, owners, crew chiefs — one person can hold several roles)
  → **PersonAlias**, **PersonTimelineEvent**. Birth/death dates carry a precision.
- **Team** → **TeamName** (name history), **TeamOwnership** (person, dates, share).
- **Manufacturer** → **CarModel**.
- **RaceEntry**: one row per car per race. Credited driver, `substituteForId`,
  team, car number (string: "0", "00", "7A"), make and model, sponsor, crew chief,
  `entryOutcome`, qualifying position/speed/time, start and finish position, laps
  completed, laps led, finish status, prize money. `recordedDriverName` keeps the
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

### 5.4 Derived statistics (Phase 2; written only by the engine)

EntryPoints, DriverSeasonStats, DriverCareerStats, DriverTrackStats,
OwnerSeasonStats, ManufacturerSeasonStats, StandingsSnapshot (drivers and owners,
after every round), RecordEntry, RecordProgression, StatsRun (engine version,
input checksum, timestamps). These tables are created together with the engine so
that their shape is driven by tested engine output.

### 5.5 Key integrity rules

- Champions, winners and poles are never stored on Season or Race.
- A car model's manufacturer must match the entry's manufacturer.
- Finish positions are unique per race; started entries only.
- Partial dates (`DatePrecision`: DAY / MONTH / YEAR / UNKNOWN) are stored as the
  first day of the known period and always displayed at their precision.
- Money is `Decimal(12,2)`; speeds are `Decimal(7,3)`.

## 6. Statistics engine (Phase 2)

Pure functions in `src/stats/`, deterministic for a given input:

1. Load canonical results per season.
2. Race level: points per entry from the season (or race override) points system;
   apply PointsAdjustments; flag wins, top 5/10, poles (qualifying position 1),
   DNFs, laps led. Only `countsForPoints` / `countsForWins` races count.
3. Standings progression: replay each season round by round, write a snapshot
   after every round for drivers and owners; configurable tiebreakers.
4. Aggregates: season, career, track, owner, manufacturer — each with
   completeness metadata (counts of unknown inputs).
5. Records: declarative registry (metric, scope, filters, minimums, ties);
   rankings plus record progression by chronological replay.
6. Persist in one transaction, stamped with engine version + input checksum.

Recompute runs after a ChangeSet is published; `stats:verify` recomputes in
shadow and diffs. Golden-fixture tests lock down points systems and tiebreakers.
Prose embeds live values with tokens such as `{{driver:richard-petty|career.wins}}`.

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
| Seasons | `/seasons`, `/seasons/[year]` (+ `/standings`, `/schedule`) |
| Races | `/seasons/[year]/races/[slug]` |
| Drivers | `/drivers`, `/drivers/[slug]` (+ season logs, track splits) |
| Teams | `/teams`, `/teams/[slug]` |
| Manufacturers | `/manufacturers`, `/manufacturers/[slug]` |
| Tracks | `/tracks`, `/tracks/[slug]` |
| Record Book | `/records/...` (Phase 5) |
| Compare / Search | `/compare`, `/search` (Phase 5) |
| Admin | `/admin/...` |

## 9. Roadmap

| Phase | Scope |
|---|---|
| 1 | Foundation: scaffold, full canonical schema + migrations, audited write layer, auth, design system, navigation, data-driven homepage, admin dashboard with management of series, seasons, points systems, tracks, people, teams, manufacturers, races, content (recap/summary/bio editor), divergence notes and change history. |
| 2 | Results entry grid, statistics engine v1, derived tables, standings, season/race/standings pages with results, golden-fixture tests. |
| 3 | CSV/JSON import: templates, mapping, validation, name resolution, dry-run impact. |
| 4 | Full driver/team/manufacturer/track pages, live statistic tokens in prose, articles, AI-assisted drafting with mandatory approval. |
| 5 | Record book, record progression, full-text search, driver comparison. |
| 6 | Continuity tooling: draft ChangeSets, shadow impact diffs, rollback UI, integrity report, stale-prose flags. |
| 7 | Population (by the administrator via import), performance, deployment. |
