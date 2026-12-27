# NASCAR Rewritten

A historical statistics archive and encyclopedia for an alternate-history NASCAR
universe that begins in 1948. The public site behaves as if it is early 1992:
records are complete through the 1991 season.

**Status: Phases 1–5 complete** (foundation; results, statistics engine; historical data import; editorial system; canon management), plus the initial Simulation Center (admin only). See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
for the approved architecture, data model, rules and roadmap.

## Running locally

Requirements: Node.js 22.19 or newer (the version in `.node-version`; wrangler refuses older ones), and PostgreSQL 16 —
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

## Hosting on Vercel (free)

The simplest free hosting: Vercel's Hobby plan runs the site, and a free Neon
PostgreSQL database (added from inside Vercel) holds the archive.

Every production deploy runs `npm run vercel-build` (`scripts/vercel-build.mjs`):

1. **Database** (`scripts/prepare-database.mjs`, production deploys only):
   `prisma migrate deploy`, the structural seed (universe clock, premier
   series, first administrator from `ADMIN_EMAIL` / `ADMIN_PASSWORD`), and
   `scripts/archive-bootstrap.ts`. The bootstrap loads the approved archive
   (the 1949 season, its storylines and the unpublished drafts) from the
   committed files, through the same audited scripts as the first time. It
   loads each part only if it is absent, so it never changes existing data
   (a 1949 season deleted in the admin stays deleted),
   and it approves, publishes and locks nothing. It uses Neon's direct
   connection (`DATABASE_URL_UNPOOLED`) when there is one. Preview deploys
   never touch the database.
2. **Build:** `next build`.

One-time setup:

1. Sign up at vercel.com with your GitHub account (Hobby plan, free).
2. **Add New → Project →** import this repository. Keep the detected Next.js
   settings and press **Deploy**. This first build has no database yet, so the
   site shows an error until step 5.
3. In the project, **Storage → Create Database → Neon** (free plan), and
   connect it to the project's **Production** environment. This adds
   `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for you.
4. **Settings → Environment Variables** (Production): `ADMIN_EMAIL`,
   `ADMIN_PASSWORD` (12+ characters), `ADMIN_NAME`. Optional:
   `EDITORIAL_AI_PROVIDER`, `ANTHROPIC_API_KEY`, `EDITORIAL_AI_MODEL`.
5. **Deployments →** the latest one **→ Redeploy**. The build log shows the
   database steps; the site is then at `https://<project>.vercel.app`, and the
   administrator can sign in at `/login`. After that, `ADMIN_PASSWORD` can be
   deleted (the account exists).

On Vercel:

- Photos are stored in the database (`MediaFile` table, `src/media/storage.ts`),
  because Vercel keeps no files between requests. Neon's free plan has
  0.5 GB of storage in all.
- Vercel refuses request bodies over 4.5 MB, so photos and import files
  larger than that cannot be uploaded there; split large imports.
- Simulations run after the response, as locally. `npm run sim:worker` can
  run from any computer with `DATABASE_URL` set to the Neon database.

## Hosting on Cloudflare (needs Workers Paid)

The site can also run on Cloudflare Workers (built with `@opennextjs/cloudflare`)
with a hosted PostgreSQL database such as Neon. Cloudflare Workers Builds
deploys every push to the production branch with `npm run deploy`
(`scripts/cloudflare-deploy.mjs`), which:

1. prepares the database when `DATABASE_URL` is set for the build, as on
   Vercel (`scripts/prepare-database.mjs`);
2. builds the Worker. A temporary Prisma client for the Workers runtime is
   generated (`scripts/prisma-generate-workers.mjs`) and the Node client is
   put back afterwards;
3. deploys it.

One-time setup in the dashboards:

1. **Database.** Create a PostgreSQL database (for example a Neon project) and
   copy its connection string (Neon: the *pooled* one; it ends in
   `sslmode=require`).
2. **Image bucket.** Cloudflare → R2 → Create bucket → `nascarrewritten-media`
   (the name in `wrangler.jsonc`).
3. **Plan.** The Worker is about 4.4 MB compressed, above the 3 MB limit of
   the Workers Free plan, so it needs Workers Paid.
4. **Worker → Settings → Build.** Build command: leave empty. Deploy command:
   `npm run deploy` (the default `npx wrangler deploy` works too: the
   `build.command` in `wrangler.jsonc` runs the same steps first). Node.js
   comes from `.node-version` (wrangler needs 22.19 or newer); a
   `NODE_VERSION` build variable, if set, must not be older. Build variables
   and secrets: `DATABASE_URL` (secret), `ADMIN_EMAIL`, `ADMIN_PASSWORD` (secret, 12+ characters), `ADMIN_NAME`.
5. **Worker → Settings → Variables and Secrets** (what the running site
   reads): `DATABASE_URL` as a secret, the same value. Optional:
   `EDITORIAL_AI_PROVIDER`, `ANTHROPIC_API_KEY` (secret), `EDITORIAL_AI_MODEL`.
6. Retry the deployment. After the first successful deploy the administrator
   exists, and `ADMIN_PASSWORD` can be removed from the build secrets.

To check a Cloudflare build locally, against a local database in `.dev.vars`
(`DATABASE_URL="postgresql://…@127.0.0.1:5432/…"`):

```bash
npm run cf:preview
```

Simulations run in the Worker after the response; the separate
`npm run sim:worker` process cannot run on Cloudflare, but can be run from any
machine with `DATABASE_URL` set to the hosted database.

On Workers, each request gets its own database client (`src/lib/db.ts`),
because a socket opened by one request cannot be used by another. Images go
to R2 (`src/media/storage.ts`). See `docs/ARCHITECTURE.md` §4.3.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database integration tests (import pipeline, editorial system, simulation isolation and workflows) on a throwaway `nascar_rewritten_unit_test` database — created and migrated automatically, wiped by every test file |
| `npm run test:e2e` | End-to-end walkthrough (Playwright) — see below |
| `npm run db:migrate` | Create/apply a migration after editing `prisma/schema.prisma` |
| `npm run db:deploy` | Apply existing migrations |
| `npm run db:seed` | Bootstrap records (safe to re-run; never creates historical data) |
| `npm run db:studio` | Browse the database |
| `npm run stats:rebuild` | Recalculate every statistic from published results |
| `npm run vercel-build` | What Vercel runs: prepare the database (production deploys), then `next build` |
| `npm run db:prepare` | Migrations, seed and archive bootstrap on the database in `DATABASE_URL_UNPOOLED` / `DATABASE_URL` |
| `npm run deploy` | Prepare the hosted database, build and deploy to Cloudflare (see Hosting on Cloudflare) |
| `npm run cf:build` / `npm run cf:preview` | Cloudflare build only / build and run it locally with wrangler |
| `npm run archive:bootstrap` | Load the approved archive into an empty database (each part only if absent) |
| `npm run stats:verify` | Recalculate in memory and compare with the stored statistics (exit 1 on any difference; `--all` lists every one) |
| `npx tsx --conditions=react-server scripts/expansion-1987-1991-enter.ts` | Enter the 1987–1991 Cup and Grand National schedules and draft plans (dry run; `--commit`) |
| `npx tsx --conditions=react-server scripts/articles-1987-1991-cleanup.ts` | Back up and delete the 1987–1991 articles (dry run; `--commit`) |
| `npm run sim:worker` | Process queued simulations in a separate process (`-- --once` to drain the queue and exit). Optional: the web server also processes them after each request that queues one |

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

   The files run in order: `simulation.spec.ts` uses the fictional 1987 season
   that `phase3.spec.ts` imports.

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

## Writing the editorial archive

Admin → **Editorial Desk** lists texts needing review, AI-assisted drafts
awaiting approval, and drivers, races, seasons, teams and tracks that have no
published text yet (each with a "write" link).

1. **Create** a document (Admin → Recaps, Bios & Articles → New). Articles get
   a dateline, headline, slug, subheadline, byline (only as printed — leave
   blank if unknown), category and tags.
2. **Write** in the section boxes. Use tokens for every figure, so it always
   matches the statistics:

   | Token | Renders |
   |---|---|
   | `{{wins driver:slug}}` | career wins (also `starts`, `poles`, `top5`, `top10`, `lapsled`, `avgfinish`, `earnings`, …) |
   | `{{wins driver:slug season:1987}}` / `track:slug` | in one season / at one track |
   | `{{championships driver:slug}}`, `{{position driver:slug season:1987}}` | titles, final standing |
   | `{{winner race:1987/race-slug}}` | race winner (also `pole`, `cautions`, `leadchanges`, `laps`, …) |
   | `{{champion season:1987}}`, `{{runnerup season:1987}}` | champion and runner-up |
   | `{{name driver:slug}}` | linked name (driver, team, manufacturer, track, race, season) |
   | `{{photo media:slug caption:"…"}}` | an image from the library, with credit |

3. **Preview & check facts.** Errors (e.g. a recap naming the wrong winner, a
   wrong champion, a year after 1991) must be fixed — there is no override.
   Warnings are advice.
4. **Relate** articles to their drivers, races, teams, tracks, makes and seasons
   (`driver:slug`, `race:1987/slug`, `season:1987`, `team:slug`, `track:slug`,
   `manufacturer:slug`) so they appear on those pages and in the archive filters.
5. **Publish.** Every revision is kept; any can be restored as a new draft.
   An article dated after the universe date stays hidden until the clock
   reaches it.
6. **Review flags.** When results change, published texts whose facts changed
   are flagged *Needs review* with the old and new values. Correct and
   republish, or mark reviewed.

**Photographs.** Admin → Media Library: upload, then record title, type,
caption, year, and the photographer/source/rights *only if known*. Place an
image on a page from the document editor ("Place photo") or inline with a photo
token. Files are stored under `storage/media` (set `MEDIA_DIR` to change it);
on Cloudflare they go to the R2 bucket bound as `MEDIA_BUCKET`, and on Vercel
(or with `MEDIA_STORAGE=database`) to the database.

**Timeline.** Championships, wins, debuts, team and track milestones and rule
changes appear automatically. Admin → Timeline adds curated events; a
divergence note can start one (only its in-universe outcome is copied, and the
event starts hidden).

**Front page.** Admin → Front Page places stories, a driver spotlight, a race of
the week, a photo, retrospectives, championship features and rivalries. Empty
slots fill themselves from the archive.

### Drafting assistant

"Generate draft" in the document editor builds a draft **only** from the
archive's records and lists what the archive does not hold. Methods:

- **Archive template** — always available, no network, figures as tokens.
- **AI model** — needs, in `.env`: `ANTHROPIC_API_KEY` and
  `EDITORIAL_AI_MODEL` (the model ID to use; there is no default).
  `EDITORIAL_AI_PROVIDER=off` disables it; `mock` uses a local test double.

Generated drafts are saved as **AI-assisted drafts** and never published
automatically: publishing requires ticking the review confirmation and passing
the fact check. The editor shows the facts the draft was given and its stated
limitations.

## Schedules and lineups, 1949–1991

`docs/canon/schedules/` holds the real schedule, tracks, purses and entrants of
every season. `scripts/schedules-enter.ts` (dry run; `--commit` to write) loads
them, and the archive bootstrap runs it on each production deploy. A season that
already has races, is locked, or was entered once before is skipped, so your
edits and deletions stand. No results are entered. The Busch Clash, the Daytona
qualifiers and The Winston are exhibitions outside the points. Most purses are
estimates, and those races say so in their notes. Only 1949 is given a points
system. The lineups are starting points: **Simulation Center → Silly Season**
proposes changes to the next one after each finished season.

Seasons 1987–1991 (Cup and Grand National) are entered by a separate loader;
see the next section. `schedules-enter.ts` stops at 1986.

## The Grand National Series and the 1987–1991 seasons

The archive has two national series: the **Cup Series** (premier, Sundays,
`/seasons`) and the **NASCAR Grand National Series** (Saturdays, from 1987,
`/grand-national`). Each race belongs to one series. Results, points,
standings, records and statistics are kept per series and never added
together. A Saturday Grand National race and a Sunday Cup race at the same
track form a **race weekend**, but they remain two races with separate
entries.

`scripts/expansion-1987-1991-enter.ts` (dry run; `--commit` to write; run on
each deploy, each step once) creates:

- the series and the expansion decisions;
- the five Cup schedules, with Texas World Speedway (College Station) on the
  last Sunday of July;
- the five 26-race Grand National schedules;
- the shared weekends and a **draft** season plan per year.

The schedules come from `docs/canon/expansion-1987-1991/`, where its README is
the working paper: every Grand National race, every Cup date moved, research
tasks and continuity notes. Cup lineups leave out anyone the universe rules out
(Kyle Petty, who died in 1983). Their seats are marked open in the plan, never
filled. Grand National lineups are the real second-series fields, plus
**Blake Roberts**, your fictional driver (Fireball Roberts's son), in every
race from 1989 for the Cicci team: the No. 34 Buick in 1989 and 1990, and a
second Cicci-Welliver Buick, the No. 84, in 1991. No season has
results: plan, simulate and approve them through
**Canon** and the **Simulation Center**. In the silly season, a strong Grand
National season can earn a driver a Cup seat or a part-time Cup schedule.

- **Record Book:** `?series=cup|gn|all`. All Series lists each series' records
  side by side.
- **Compare → Driver vs. Driver** (`/compare/drivers`): two drivers by series,
  career, season or range, with head-to-head results from shared races.
- **Compare → Rewritten vs. Real Life:** shows real-world figures imported and
  approved in **Admin → Real-Life Reference Data**. Only verified lines are
  shown, and they are never stored with the archive's results. Any driver with
  archive races can be chosen; until real figures are approved for them, the
  real-life column says "Historical data unavailable". A ready-made import of the real
  1987–1991 second-series seasons is in
  `docs/canon/expansion-1987-1991/real-life-gn-1987-1991.csv`.
- **Article cleanup:** `scripts/articles-1987-1991-cleanup.ts` (dry run;
  `--commit`; run once on deploy) backs up and deletes the 1987–1991 news
  articles. **Admin → Article Backups** lists and restores them.

`ratings.json` in the same folder holds starting ratings for drivers (raw speed,
qualifying) and teams (equipment, reliability), entered once by
`scripts/ratings-enter.ts`. See `docs/ARCHITECTURE.md` §13.5.

## Populating a season (canon management)

Admin → **Canon** holds the private tools for filling the archive one season at
a time. None of it appears on the public site: a season page appears only once
its season record exists, and until the season is approved as complete it
carries the note "The complete record of this season is still being compiled."

- **Archive Completion** (`/admin/canon`) — counts taken from the records for
  every year 1948–1991: stage, races, published results, standings, texts,
  continuity, and register gaps. Filter by season range, stage or entity.
- **Season workspace** (`/admin/canon/<year>`) — the population checklist, the
  season plan, canon vs. calculation, decisions, research, continuity and
  approval for one year.
- **Continuity Checker** (`/admin/canon/continuity`) — cross-season checks with
  errors, warnings and information. It never changes data; findings are fixed
  on the record's own page or documented as approved exceptions with a reason.
- **Decisions & Divergence** — each alternate-history decision is proposed,
  approved or rejected, linked to the records it concerns, and shows the
  seasons and texts that need review if it changes.
- **Research** — sources and notes with a confidence level. A reference is not
  canon and never says more than the source does.
- **Storylines & Rivalries** — threads that run across seasons (rivalries,
  careers and team fortunes, news developments), with the people, owners,
  crew chiefs, teams, makes and tracks involved and a dated beat for each
  development. Each season workspace shows what it inherits from earlier
  seasons and what it hands on; the continuity checker flags an open storyline
  the next season's plan does not address, and any invented or altered record
  with no approved decision explaining it.

Canon proposals and the universe rules are in `docs/canon/`.

An approved season can also be entered by script from its canon folder: see
`docs/ARCHITECTURE.md` §11.8. For 1949:

```bash
npx tsx --conditions=react-server scripts/canon-1949-enter.ts --commit
```

```bash
npx tsx --conditions=react-server scripts/canon-1949-storylines.ts --commit
```

```bash
npx tsx --conditions=react-server scripts/canon-1949-editorial.ts --commit
```

Without `--commit` each one only checks. The editorial script saves drafts
and never publishes.

The workflow, in order:

1. Plan the canon for the year: points races, points system, planned final
   standings (blank places stay unknown), drivers, teams, makes, tracks,
   storylines and events; link decisions and research; **approve the canon**.
2. Set up the points system and create the season record.
3. Enter the schedule (race editor or import).
4. Complete the register: drivers' established debuts, teams, makes'
   participation years, tracks and layouts.
5. Import or enter results and publish each race.
6. Add qualifying and 7. race-day details as far as they are known (optional).
8. Verify standings on the Statistics Engine page.
9. Confirm the calculated champion matches canon; mark the season Complete.
10. Write the season summary and race recaps; clear review flags.
11. Record a continuity check; fix records or document exceptions.
12. **Approve the season as complete**, optionally locking it.

The stage shown for each year (Not started → Researching → Canon planning →
Data entry → Verification → Editorial completion → Complete) is computed from
these records, never set by hand. Approved canon and completed seasons can only
be reopened with a recorded reason. See `docs/ARCHITECTURE.md` §11.

## Simulation Center

**Admin → Simulation Center** simulates races and seasons from the archive's
own records, for research. A simulation is never history: its results are
stored apart from the archive, never shown publicly, never counted in
statistics, and change canon only through reviewed consequences. Details:
`docs/ARCHITECTURE.md` §13.

1. **Inputs.** Rate drivers, teams, manufacturers and track layouts (1–100,
   per season, with a basis: documented with a research reference, or
   estimated / alternate history with an explanation). Describe eras (how the
   field was set, cautions, failure rates…). Anything left blank is unknown:
   the engine uses a neutral value and lists it as an assumption.
2. **Relationships.** Propose driver relationships. A researched one needs an
   attached source before approval; an alternate-history one needs an approval
   note. Only approved, active ones affect simulations, and they never force an
   incident.
3. **Run.** Race Simulator (an archive race's configuration and entry list, or
   a custom race) or Season Simulator (a season's schedule). Give a seed to
   reproduce a result, or leave it blank. Runs process in the background; the
   run page shows progress, results, events, assumptions, validation and
   standings scored by the archive's own points engine.
4. **Review.** Submit a completed run for review, approve or reject it, archive
   it, reproduce it exactly, re-run it with current data, compare two runs,
   export JSON or CSV. Approving a run never enters its results anywhere.
5. **Consequences.** Proposals from approved runs (or recorded by hand) are
   approved, rejected, modified, deferred or sent for research. Approval is one
   change set; locked or completed seasons block it; archive-level changes
   become proposed decisions in Decisions & Divergence.

World simulation (offseason developments) is planned and marked as not
available.

## Data rules (short version)

- Race results are the single source of truth; points, standings, champions and
  records are computed by one engine (`src/stats`), never typed in. Penalties are
  documented points adjustments, never overrides.
- A blank field means **unknown** and is stored as `null` — never as zero.
- Dates can be partial (`1937`, `1937-07`, `1937-07-02`) and are shown only as
  precisely as they are known.
- Every change is recorded in **Admin → Change History** with before/after values.
- Alternate-history markers (canon status, divergence ledger), season plans,
  continuity findings and research references are admin-only.
- A proposed decision is not canon; only approved decisions start timeline
  events. Warnings never change canon by themselves.
- Each series is separate: a Grand National start is not a Cup start, and
  no total adds the two. Real-life reference figures are never archive
  statistics.
- Simulations are research material: they never write archive records,
  results or statistics, and nothing they propose applies without approval.
- Prose never hard-codes a statistic it can take from a token; texts that
  contradict the results cannot be published; generated text is never
  published without an administrator's approval.
