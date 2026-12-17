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

## Data rules (short version)

- Race results are the single source of truth; standings, champions and records
  are computed, never typed in.
- A blank field means **unknown** and is stored as `null` — never as zero.
- Dates can be partial (`1937`, `1937-07`, `1937-07-02`) and are shown only as
  precisely as they are known.
- Every change is recorded in **Admin → Change History** with before/after values.
- Alternate-history markers (canon status, divergence ledger) are admin-only.
