# NASCAR Rewritten

A historical statistics archive and encyclopedia for an alternate-history NASCAR
universe that begins in 1948. The public site behaves as if it is early 1992:
records are complete through the 1991 season.

**Status: Phases 1–3 complete** (foundation; results, statistics engine; historical data import). See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
for the approved architecture, data model, rules and roadmap.

## Running locally

Requirements: Node.js 20.9 or newer (developed on 22), and PostgreSQL 16 —
either through Docker or a local install.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your environment file and **change `ADMIN_PASSWORD`** (12+ characters):

   ```bash
   cp .env.example .env
   ```

3. Start PostgreSQL. With Docker:

   ```bash
   docker compose up -d
   ```

   Without Docker, create a database and user matching `DATABASE_URL` in `.env`.

4. Create the tables and the bootstrap records (universe clock, premier series,
   your administrator account):

   ```bash
   npm run db:deploy
   ```

   ```bash
   npm run db:seed
   ```

5. Start the site:

   ```bash
   npm run dev
   ```

   - Public archive: <http://localhost:3000>
   - Administration: <http://localhost:3000/admin> (sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`)

To create another administrator or reset a password:

```bash
npm run admin:create -- --email you@example.com --name "Your Name"
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database integration tests (import pipeline) on a throwaway `nascar_rewritten_unit_test` database — created and migrated automatically, wiped by every test file |
| `npm run test:e2e` | End-to-end walkthrough (Playwright) — see below |
| `npm run db:migrate` | Create/apply a migration after editing `prisma/schema.prisma` |
| `npm run db:deploy` | Apply existing migrations |
| `npm run db:seed` | Bootstrap records (safe to re-run; never creates historical data) |
| `npm run db:studio` | Browse the database |
| `npm run stats:rebuild` | Recalculate every statistic from published results |
| `npm run stats:verify` | Recalculate in memory and compare with the stored statistics (exit 1 on any difference; `--all` lists every one) |

## End-to-end tests

The e2e suite creates records, so it runs against a **separate database whose
name ends in `_test`** (the setup refuses any other name and wipes it before
each run).

1. Create the test database (once), for example `nascar_rewritten_test`, then apply migrations to it:

   ```bash
   DATABASE_URL="postgresql://nascar:nascar@localhost:5432/nascar_rewritten_test" npm run db:deploy
   ```

2. Start a dev server pointed at it:

   ```bash
   DATABASE_URL="postgresql://nascar:nascar@localhost:5432/nascar_rewritten_test" npm run dev
   ```

3. In another terminal, run the suite (uses `ADMIN_PASSWORD` from the seed;
   override with `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`):

   ```bash
   E2E_DATABASE_URL="postgresql://nascar:nascar@localhost:5432/nascar_rewritten_test" E2E_ADMIN_PASSWORD="your-admin-password" npm run test:e2e
   ```

## Entering a historical race

1. **Admin → Seasons**: the season exists with its drivers' (and optionally
   owners') points system. Build systems in **Admin → Points Systems** from rule
   components: position table, distance bands, laps completed, start / win /
   lap-led / most-laps-led / pole bonuses, qualifying table, rounding, tiebreakers.
2. **Admin → Races → New race**: date, track and layout, scheduled and actual
   laps, status Completed.
3. **Results grid** tab: one row per car, including DNQs and withdrawals.
   Type a driver or team to pick from the database, or use *Create driver* /
   *Create team*. Leave anything unknown blank. Keys: Enter / Shift+Enter move
   down / up (Enter on the last row adds a row), Alt+↑/↓ reorder, Alt+N insert,
   Alt+Backspace remove, Ctrl+S save. Tools: sort by finish, number finishes in
   row order, fill starts from qualifying, bulk edit selected rows. Relief drivers
   are added below the grid. **Save draft** as often as you like; drafts are private.
4. **Race day** tab: weather outcome and conditions, delays, official caution and
   lead-change totals, itemised cautions and red flags, margin, pole (only if it
   was not simply the fastest qualifier, or "no pole awarded"), fastest lap, and a
   Verified / Provisional / Incomplete / Unknown status per data category.
5. Back on the grid, **Validate & publish**. Errors (for example duplicate
   finishing positions) block publishing; warnings do not. Publishing recalculates
   every statistic in the same transaction.
6. To correct a published race, edit it and give a reason; standings, records and
   every page update automatically and the change is kept in Change History. A
   locked season must be unlocked (with a reason) first.

## Importing historical data

**Admin → Import Data.** Nothing reaches the archive until you have reviewed a
complete dry run and approved it.

1. **Templates.** Download a CSV or JSON template for any of the 18 types
   (full season, schedule, results, qualifying, drivers, teams, tracks,
   manufacturers & models, seasons & points systems, standings to check, points
   adjustments, cautions, red flags, weather & delays, lap leaders, fastest laps,
   recaps / summaries / biographies, divergence notes). Each lists every
   accepted column with example values. `e2e/fixtures/import/test-season-1987.json`
   is a complete worked example (a fictional test season, not archive data).
2. **Upload** one or more files. Several CSVs make one import (e.g. a season's
   schedule + results + cautions + lap leaders); the type is detected from the
   file name or chosen by you. A whole season is one JSON file.
3. **Files & columns.** Headers are matched loosely (`Fin`, `Pos`, `Finish` all
   work); correct the mapping where needed.
4. **Match records.** Every driver, owner, team, track, configuration, make and
   model is matched against the archive. Only certain matches are accepted
   automatically (an `id:`/`slug:` pin, the exact full name or a recorded alias,
   or the name written without the recorded middle name — each only when it is
   the sole candidate and no birth year conflicts). Everything else
   ("Dewie Hargrove", "Bob Allison", "Brisco Bros Racing", two spellings inside
   one file) is shown with candidates and reasons for you to decide: *same as*,
   *create new*, *keep name only*, or link by slug. Your decisions are remembered
   as aliases.
5. **Preview & approve.** The dry run performs the whole import in a
   transaction that is always rolled back — including the statistics rebuild and
   verification — and shows records created / updated / removed / skipped /
   rejected, the statistics and championship impact, each race (new, identical,
   or *compare archive → import* with every changed field), and errors
   (blocking) vs warnings vs notes. An existing race that differs needs
   *update* or *skip*; changing existing records needs a reason. Choose the
   publishing workflow (publish results or keep them as drafts; content as
   drafts or published; canon status for new records — *Unreviewed* by default,
   because real-world data is not assumed to be Rewritten history).
6. **Approve**: tick the confirmation and commit. The import runs again in one
   recorded change set, statistics are rebuilt and verified, and the commit is
   refused if anything differs from the preview or does not verify.
7. **History** (bottom of the Import page): every import with date, files,
   type, counts, errors/warnings, statistics status and administrator, a
   downloadable error report (CSV), and **Roll back** for committed imports
   (refused if later changes depend on them, or if the season is now locked).

Population can go race by race or season by season, in any order; a race can
be imported before its whole season exists (the season is created *in
progress*). Locked seasons are never changed by an import.

## Data rules (short version)

- Race results are the single source of truth; points, standings, champions and
  records are computed by one engine (`src/stats`), never typed in. Penalties are
  documented points adjustments, never overrides.
- A blank field means **unknown** and is stored as `null` — never as zero.
- Dates can be partial (`1937`, `1937-07`, `1937-07-02`) and are shown only as
  precisely as they are known.
- Every change is recorded in **Admin → Change History** with before/after values.
- Alternate-history markers (canon status, divergence ledger) are admin-only.
