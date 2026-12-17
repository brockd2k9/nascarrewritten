# NASCAR Rewritten

A historical statistics archive and encyclopedia for an alternate-history NASCAR
universe that begins in 1948. The public site behaves as if it is early 1992:
records are complete through the 1991 season.

**Status: Phase 1 (foundation).** See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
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

## Data rules (short version)

- Race results are the single source of truth; points, standings, champions and
  records are computed by one engine (`src/stats`), never typed in. Penalties are
  documented points adjustments, never overrides.
- A blank field means **unknown** and is stored as `null` — never as zero.
- Dates can be partial (`1937`, `1937-07`, `1937-07-02`) and are shown only as
  precisely as they are known.
- Every change is recorded in **Admin → Change History** with before/after values.
- Alternate-history markers (canon status, divergence ledger) are admin-only.
