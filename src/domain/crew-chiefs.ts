import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { planHiring, type HiringTeamSeason } from "@/simulation/crew-chief-hiring";
import { chiefRating, jobRecords, jobsInUniverse, STARTER_CREW_CHIEFS, type ChiefRecord, type StarterCrewChief } from "@/simulation/crew-chiefs";
import { newSeed } from "@/simulation/rng";
import { formOf } from "@/simulation/silly-season";
import { audited, type Actor, type ChangeLog } from "./audit";

/**
 * The crew chief register and crew chiefs joining, leaving or moving between
 * teams (the owner's request, 2026-12-22). Only real people; the simulator
 * only uses pairings the owner approved.
 */

type Client = Tx | typeof db;

export interface TenureInput { personId: string; teamId: string; startYear: number; endYear: number | null; source: string | null }

/** A pairing the owner adds is approved: the owner's own entry. */
export async function createTenure(actor: Actor, d: TenureInput) {
  if (d.endYear != null && d.endYear < d.startYear) throw new DomainError("The last year is before the first year.");
  const [person, team] = await Promise.all([db.person.findUnique({ where: { id: d.personId } }), db.team.findUnique({ where: { id: d.teamId }, select: { name: true } })]);
  if (!person || !team) throw new DomainError("Choose a person and a team.");
  await checkFree(db, d.personId, d);
  return audited(actor, `Added ${displayName(person)} as ${team.name}'s crew chief from ${d.startYear}`, async (tx, log) => {
    await ensureCrewChiefRole(tx, log, person.id);
    const row = await tx.crewChiefTenure.create({ data: { ...d, status: "APPROVED" } });
    await log.created("CrewChiefTenure", row);
    return row;
  });
}

async function ensureCrewChiefRole(tx: Tx, log: ChangeLog, personId: string) {
  const p = await tx.person.findUniqueOrThrow({ where: { id: personId } });
  if (p.roles.includes("CREW_CHIEF")) return;
  const after = await tx.person.update({ where: { id: personId }, data: { roles: [...p.roles, "CREW_CHIEF"] } });
  await log.updated("Person", p, after);
}

/** Real crew chiefs of the starter list who are not in the people register as crew chiefs (nor turned down). */
export async function starterLeft(): Promise<StarterCrewChief[]> {
  const [people, refused] = await Promise.all([
    db.person.findMany({ where: { roles: { has: "CREW_CHIEF" } }, select: { slug: true } }),
    db.crewChiefTenure.findMany({ where: { personId: null, status: "REJECTED" }, select: { personSlug: true } }),
  ]);
  const have = new Set([...people.map((p) => p.slug), ...refused.map((r) => r.personSlug)]);
  return STARTER_CREW_CHIEFS.filter((c) => !have.has(c.slug));
}

/** Add the starter list's crew chiefs to the people register. They have no team until one hires them. */
export async function addStarterCrewChiefs(actor: Actor): Promise<number> {
  const add = await starterLeft();
  if (!add.length) return 0;
  await audited(
    actor,
    `Added ${add.length} crew chiefs from the starter list`,
    async (tx, log) => {
      const known = await tx.person.findMany({ where: { slug: { in: add.map((s) => s.slug) } } });
      for (const p of known) await ensureCrewChiefRole(tx, log, p.id);
      const slugs = new Set(known.map((p) => p.slug));
      const made = await tx.person.createManyAndReturn({
        data: add.filter((s) => !slugs.has(s.slug)).map((s) => ({ slug: s.slug, firstName: s.firstName, lastName: s.lastName, roles: ["CREW_CHIEF" as const], canonStatus: "HISTORICAL" as const, notes: s.jobs[0]?.source ?? null })),
      });
      await log.createdMany("Person", made);
    },
    { long: true },
  );
  return add.length;
}

/** The season from which a crew chief is around to be hired: the list's, else his first job here (null = not known). */
const AROUND = new Map(STARTER_CREW_CHIEFS.map((c) => [c.slug, c.careerFrom]));
export async function crewChiefPool(client: Client) {
  const people = await client.person.findMany({
    where: { roles: { has: "CREW_CHIEF" } },
    select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, deathDate: true, crewChiefTenures: { select: { startYear: true, status: true } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return people.map(({ crewChiefTenures: t, ...p }) => ({
    ...p,
    // Turned down altogether: rejected, and nothing else on record.
    refused: t.length > 0 && t.every((x) => x.status === "REJECTED") && !AROUND.has(p.slug),
    from: AROUND.get(p.slug) ?? (t.length ? Math.min(...t.map((x) => x.startYear)) : null),
  }));
}

/** Each team's premier seasons: cars per race, share of the races and published results. */
async function teamSeasons(client: Client): Promise<Map<string, Map<number, HiringTeamSeason>>> {
  const rows = await client.$queryRaw<{ teamId: string; year: number; entries: number; races: number; total: number; starts: number; top5: number; wins: number; score: number }[]>`
    WITH race AS (
      SELECT r.id, s.year, r."resultsState"::text = 'PUBLISHED' AS run, count(r.id) OVER (PARTITION BY s.year)::int AS total
      FROM "Race" r JOIN "Season" s ON s.id = r."seasonId" JOIN "Series" x ON x.id = s."seriesId" WHERE x."isPremier"
    ), field AS (SELECT "raceId", count(*) AS n FROM "RaceEntry" WHERE "finishPosition" IS NOT NULL GROUP BY 1)
    SELECT e."teamId", race.year, race.total, count(*)::int AS entries, count(DISTINCT e."raceId")::int AS races,
      (count(*) FILTER (WHERE run AND e."finishPosition" IS NOT NULL))::int AS starts,
      (count(*) FILTER (WHERE run AND e."finishPosition" <= 5))::int AS top5,
      (count(*) FILTER (WHERE run AND e."finishPosition" = 1))::int AS wins,
      coalesce(sum(100.0 * greatest(0, f.n - e."finishPosition") / greatest(1, f.n - 1)) FILTER (WHERE run), 0)::float AS score
    FROM "RaceEntry" e JOIN race ON race.id = e."raceId" LEFT JOIN field f ON f."raceId" = e."raceId"
    WHERE e."teamId" IS NOT NULL AND e."entryOutcome"::text <> 'WITHDRAWN'
    GROUP BY 1, 2, 3`;
  const out = new Map<string, Map<number, HiringTeamSeason>>();
  for (const r of rows) {
    const s = { cars: Math.max(1, Math.round(r.entries / r.races)), share: r.races / r.total, starts: r.starts, top5: r.top5, wins: r.wins, form: formOf(r) };
    out.set(r.teamId, (out.get(r.teamId) ?? new Map<number, HiringTeamSeason>()).set(r.year, s));
  }
  return out;
}

/** The last premier season with published results (null = none), and the season to come after it. */
export async function seasonReached(client: Client): Promise<{ reached: number | null; next: number | null }> {
  const premier = { series: { isPremier: true } };
  const [last, first, end] = await Promise.all([
    client.season.findFirst({ where: { ...premier, races: { some: { resultsState: "PUBLISHED" } } }, orderBy: { year: "desc" }, select: { year: true } }),
    client.season.findFirst({ where: { ...premier, races: { some: { entries: { some: {} } } } }, orderBy: { year: "asc" }, select: { year: true } }),
    client.season.findFirst({ where: { ...premier, races: { some: { entries: { some: {} } } } }, orderBy: { year: "desc" }, select: { year: true } }),
  ]);
  return { reached: last?.year ?? null, next: last ? Math.min(last.year + 1, Math.max(last.year, end?.year ?? 0)) : (first?.year ?? null) };
}

/**
 * Work out who hires whom from the first season to the season to come, around
 * the pairings already approved, and propose it. Hirings still proposed from
 * an earlier go are replaced. Returns how many are proposed.
 */
export async function proposeHirings(tx: Tx, log: ChangeLog, seed: string): Promise<number> {
  const { next } = await seasonReached(tx);
  if (next == null) return 0;
  const stale = await tx.crewChiefTenure.findMany({ where: { hired: true, status: "PROPOSED" } });
  for (const r of stale) await log.deleted("CrewChiefTenure", r);
  await tx.crewChiefTenure.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });

  const pool = (await crewChiefPool(tx)).filter((p) => p.from != null && !p.refused);
  const [teams, jobs, turnedDown, moves, closed, driving] = await Promise.all([
    teamSeasons(tx),
    universeJobs(tx),
    tx.crewChiefTenure.findMany({ where: { status: "REJECTED", personId: { not: null } }, select: { personId: true, teamId: true } }),
    tx.consequenceProposal.findMany({ where: { kind: "CREW_CHIEF_CHANGE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, select: { payload: true } }),
    tx.team.findMany({ where: { closedAfterYear: { not: null } }, select: { id: true, closedAfterYear: true } }),
    tx.$queryRaw<{ id: string; year: number }[]>`
      SELECT e."driverId" AS id, s.year FROM "RaceEntry" e JOIN "Race" r ON r.id = e."raceId" JOIN "Season" s ON s.id = r."seasonId" JOIN "Series" x ON x.id = s."seriesId"
      JOIN "Person" p ON p.id = e."driverId"
      WHERE x."isPremier" AND 'CREW_CHIEF' = ANY(p.roles::text[]) AND e."entryOutcome"::text <> 'WITHDRAWN'
      GROUP BY 1, 2 HAVING count(*) * 2 >= (SELECT count(*) FROM "Race" r2 WHERE r2."seasonId" = min(s.id))`,
  ]);
  const plan = planHiring({
    seed,
    from: Math.min(...[...teams.values()].flatMap((m) => [...m.keys()])),
    through: next,
    teams,
    closedAfter: new Map(closed.map((t) => [t.id, t.closedAfterYear])),
    chiefs: pool.map((p) => ({ id: p.id, from: p.from!, died: p.deathDate?.getUTCFullYear() ?? null, drives: new Set(driving.filter((d) => d.id === p.id).map((d) => d.year)) })),
    jobs: jobs.map((j) => ({ personId: j.personId!, teamId: j.teamId, startYear: j.startYear, endYear: j.endYear })),
    refused: new Set(turnedDown.map((r) => `${r.personId}|${r.teamId}`)),
    waiting: new Set(moves.flatMap((m) => { const c = m.payload as { personId?: string; toTeamId?: string | null }; return [c.personId, c.toTeamId].filter((x): x is string => !!x); })),
  });
  const rows = await tx.crewChiefTenure.createManyAndReturn({ data: plan.map((j) => ({ ...j, hired: true, status: "PROPOSED" as const })) });
  await log.createdMany("CrewChiefTenure", rows);
  return rows.length;
}

/** The owner's button: work out the hirings (again, with new luck). */
export async function workOutHirings(actor: Actor, seed = newSeed()): Promise<number> {
  return audited(actor, "Worked out crew chief hirings", (tx, log) => proposeHirings(tx, log, seed), { long: true, reason: `Seed ${seed}` });
}

const overlaps = (a: { startYear: number; endYear: number | null }, b: { startYear: number; endYear: number | null }) => a.startYear <= (b.endYear ?? Infinity) && b.startYear <= (a.endYear ?? Infinity);

/** Someone cannot work for two teams at once. */
async function checkFree(client: Client, personId: string, d: { startYear: number; endYear: number | null }, except?: string) {
  const busy = (await universeJobs(client, [personId])).find((j) => j.id !== except && overlaps(j, d));
  if (busy) throw new DomainError(`${displayName(busy.person!)} is ${busy.team.name}'s crew chief ${busy.startYear}–${busy.endYear ?? ""}. Change that first.`);
}

/** Approve every pairing still proposed (the owner's bulk decision), adding the crew chiefs not yet in the people register. */
export async function approveAllTenures(actor: Actor): Promise<number> {
  const proposed = await db.crewChiefTenure.findMany({ where: { status: "PROPOSED" }, orderBy: [{ startYear: "asc" }, { createdAt: "asc" }] });
  // A hiring worked out before the owner put him, or someone else, there no longer fits.
  const [jobs, teams] = await Promise.all([universeJobs(db), teamSeasons(db)]);
  const stale = proposed.filter((t) => t.hired && (jobs.some((j) => j.personId === t.personId && overlaps(j, t)) || jobs.filter((j) => j.teamId === t.teamId && overlaps(j, { startYear: t.startYear, endYear: t.startYear })).length >= (teams.get(t.teamId)?.get(t.startYear)?.cars ?? 1)));
  const before = proposed.filter((t) => !stale.includes(t));
  if (!proposed.length) return 0;
  await audited(
    actor,
    `Approved ${before.length} proposed crew chief pairings`,
    async (tx, log) => {
      for (const t of stale) await log.deleted("CrewChiefTenure", t);
      await tx.crewChiefTenure.deleteMany({ where: { id: { in: stale.map((t) => t.id) } } });
      const unlinked = before.filter((t) => !t.personId);
      const named = new Map<string, (typeof before)[number]>();
      for (const t of unlinked) {
        if (!t.personSlug || !t.firstName || !t.lastName) throw new DomainError("One of the proposed pairings names no person. Delete it first.");
        if (!named.has(t.personSlug)) named.set(t.personSlug, t);
      }
      const ids = new Map((await tx.person.findMany({ where: { slug: { in: [...named.keys()] } }, select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
      const missing = [...named].filter(([slug]) => !ids.has(slug));
      if (missing.length) {
        const made = await tx.person.createManyAndReturn({ data: missing.map(([slug, t]) => ({ slug, firstName: t.firstName!, lastName: t.lastName!, roles: ["CREW_CHIEF" as const], canonStatus: "HISTORICAL" as const, notes: t.source })) });
        await log.createdMany("Person", made);
        for (const p of made) ids.set(p.slug, p.id);
      }
      for (const slug of named.keys()) await tx.crewChiefTenure.updateMany({ where: { id: { in: unlinked.filter((t) => t.personSlug === slug).map((t) => t.id) } }, data: { personId: ids.get(slug)! } });

      const personIds = [...new Set(before.map((t) => t.personId ?? ids.get(t.personSlug!)!))];
      const lacking = await tx.person.findMany({ where: { id: { in: personIds }, NOT: { roles: { has: "CREW_CHIEF" } } } });
      if (lacking.length) {
        const where = { id: { in: lacking.map((p) => p.id) } };
        await tx.person.updateMany({ where, data: { roles: { push: "CREW_CHIEF" } } });
        const after = new Map((await tx.person.findMany({ where })).map((p) => [p.id, p]));
        await log.updatedMany("Person", lacking.map((p) => ({ before: p, after: after.get(p.id)! })));
      }

      const where = { id: { in: before.map((t) => t.id) } };
      await tx.crewChiefTenure.updateMany({ where, data: { status: "APPROVED" } });
      const after = new Map((await tx.crewChiefTenure.findMany({ where })).map((t) => [t.id, t]));
      await log.updatedMany("CrewChiefTenure", before.map((b) => ({ before: b, after: after.get(b.id)! })));
    },
    { long: true },
  );
  return before.length;
}

/** Approve, reject or reopen a pairing. Approving one whose person is not in the register adds the person (a real crew chief). */
export async function decideTenure(actor: Actor, id: string, status: "APPROVED" | "REJECTED" | "PROPOSED") {
  const before = await db.crewChiefTenure.findUnique({ where: { id }, include: { team: { select: { name: true } } } });
  if (!before) throw new DomainError("That pairing is no longer in the register.");
  const named = before.personId ? await db.person.findUnique({ where: { id: before.personId } }) : null;
  const who = named ? displayName(named) : before.firstName ? `${before.firstName} ${before.lastName}` : "crew chief";
  if (status === "APPROVED" && before.status !== "APPROVED" && before.personId) await checkFree(db, before.personId, before, id);
  return audited(actor, `${status === "APPROVED" ? "Approved" : status === "REJECTED" ? "Rejected" : "Reopened"} ${who} at ${before.team.name} (${before.startYear})`, async (tx, log) => {
    let personId = before.personId;
    if (status === "APPROVED" && !personId) {
      if (!before.personSlug || !before.firstName || !before.lastName) throw new DomainError("This pairing names no person.");
      const existing = await tx.person.findUnique({ where: { slug: before.personSlug } });
      if (existing) personId = existing.id;
      else {
        const p = await tx.person.create({ data: { slug: before.personSlug, firstName: before.firstName, lastName: before.lastName, roles: ["CREW_CHIEF"], canonStatus: "HISTORICAL", notes: before.source } });
        await log.created("Person", p);
        personId = p.id;
      }
    }
    if (status === "APPROVED") await ensureCrewChiefRole(tx, log, personId!);
    const { team: _team, ...row } = before;
    const after = await tx.crewChiefTenure.update({ where: { id }, data: { status, personId } });
    await log.updated("CrewChiefTenure", row, after);
  });
}

/** Change a pairing: who, which team, which seasons (not one that an approved proposal made or ended). The owner's change approves it. */
export async function updateTenure(actor: Actor, id: string, d: TenureInput) {
  if (d.endYear != null && d.endYear < d.startYear) throw new DomainError("The last season is before the first season.");
  const [before, person, team] = await Promise.all([db.crewChiefTenure.findUnique({ where: { id } }), db.person.findUnique({ where: { id: d.personId } }), db.team.findUnique({ where: { id: d.teamId }, select: { name: true } })]);
  if (!before) throw new DomainError("That pairing is no longer in the register.");
  if (before.proposalId || before.endedByProposalId) throw new DomainError("This pairing was changed by an approved proposal; it cannot be edited.");
  if (!person || !team) throw new DomainError("Choose a person and a team.");
  await checkFree(db, d.personId, d, id);
  return audited(actor, `Changed a crew chief pairing: ${displayName(person)} at ${team.name} ${d.startYear}–${d.endYear ?? ""}`, async (tx, log) => {
    await ensureCrewChiefRole(tx, log, person.id);
    const after = await tx.crewChiefTenure.update({ where: { id }, data: { ...d, status: "APPROVED", personSlug: null, firstName: null, lastName: null } });
    await log.updated("CrewChiefTenure", before, after);
  });
}

/**
 * The register used to give each crew chief the team and season he had in
 * real life. Take those rows out (the owner's rule, 2026-12-24): he is free
 * until a team here hires him. Only rows still as the starter list made them
 * go; edited, typed and rejected rows and moves made here stay.
 */
export async function dropRealLifeTeams(actor: Actor, commit = true): Promise<number> {
  const list = new Set(STARTER_CREW_CHIEFS.flatMap((c) => c.jobs.map((j) => `${c.slug}|${j.team}|${j.startYear}`)));
  const ends = new Set(STARTER_CREW_CHIEFS.flatMap((c) => c.jobs.map((j) => `${c.slug}|${j.team}|${j.startYear}|${j.endYear}`)));
  const rows = (await db.crewChiefTenure.findMany({ where: { personSlug: { not: null }, proposalId: null, endedByProposalId: null, status: { not: "REJECTED" } }, include: { team: { select: { slug: true } } } }))
    .filter((r) => { const k = `${r.personSlug}|${r.team.slug}|${r.startYear}`; return r.endYear == null ? list.has(k) : ends.has(`${k}|${r.endYear}`); })
    .map(({ team: _team, ...row }) => row);
  if (!commit || !rows.length) return rows.length;
  await audited(
    actor,
    "Took the real-life teams out of the crew chief register",
    async (tx, log) => {
      for (const row of rows) await log.deleted("CrewChiefTenure", row);
      await tx.crewChiefTenure.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
      await proposeHirings(tx, log, newSeed());
    },
    { long: true, reason: "The owner's rule: only what crew chiefs do in this universe matters" },
  );
  return rows.length;
}

export async function deleteTenure(actor: Actor, id: string) {
  const before = await db.crewChiefTenure.findUnique({ where: { id } });
  if (!before) throw new DomainError("That pairing is no longer in the register.");
  if (before.proposalId || before.endedByProposalId) throw new DomainError("This pairing was changed by an approved proposal; it cannot be deleted.");
  return audited(actor, "Deleted a crew chief pairing", async (tx, log) => {
    await tx.crewChiefTenure.delete({ where: { id } });
    await log.deleted("CrewChiefTenure", before);
  });
}

/** Races from `season` on whose results are not published: the entries a crew chief change may touch. */
const laterOpen = (season: number): Prisma.RaceWhereInput => ({ season: { series: { isPremier: true }, year: { gte: season }, isLocked: false }, resultsState: { not: "PUBLISHED" } });

/** A crew chief leaves `fromTeamId` after the season before `season` and/or joins `toTeamId` for `season`. */
export async function moveCrewChief(tx: Tx, log: ChangeLog, c: { season: number; personId: string; fromTeamId: string | null; toTeamId: string | null }, proposalId: string | null) {
  if (!c.fromTeamId && !c.toTeamId) throw new DomainError("Choose the team the crew chief leaves or joins.");
  const person = await tx.person.findUnique({ where: { id: c.personId } });
  if (!person) throw new DomainError("That person is no longer in the register.");
  const name = displayName(person);
  if (person.deathDate && person.deathDate < new Date(Date.UTC(c.season, 0, 1))) throw new DomainError(`${name} died before ${c.season}.`);
  if (c.fromTeamId) {
    const job = (await universeJobs(tx, [c.personId])).find((r) => r.teamId === c.fromTeamId && r.startYear < c.season && (r.endYear == null || r.endYear >= c.season));
    const row = job && (await tx.crewChiefTenure.findUnique({ where: { id: job.id } }));
    if (!row) throw new DomainError(`${name} is not with this team going into ${c.season}.`);
    const after = await tx.crewChiefTenure.update({ where: { id: row.id }, data: { endYear: c.season - 1, realEndYear: row.proposalId ? row.realEndYear : row.endYear, endedByProposalId: proposalId, notes: [row.notes, `Left after the ${c.season - 1} season (in this universe).`].filter(Boolean).join("\n") } });
    await log.updated("CrewChiefTenure", row, after);
    for (const e of await tx.raceEntry.findMany({ where: { teamId: c.fromTeamId, crewChiefId: c.personId, race: laterOpen(c.season) } })) {
      const ea = await tx.raceEntry.update({ where: { id: e.id }, data: { crewChiefId: null } });
      await log.updated("RaceEntry", e, ea);
    }
  }
  if (c.toTeamId) {
    const team = await tx.team.findUniqueOrThrow({ where: { id: c.toTeamId } });
    if (team.closedAfterYear != null && team.closedAfterYear < c.season) throw new DomainError(`${team.name} closed after ${team.closedAfterYear}.`);
    const busy = (await universeJobs(tx, [c.personId])).find((r) => r.startYear <= c.season && (r.endYear == null || r.endYear >= c.season));
    if (busy) throw new DomainError(`${name} is ${busy.team.name}'s crew chief in ${c.season}.`);
    await ensureCrewChiefRole(tx, log, c.personId);
    const row = await tx.crewChiefTenure.create({ data: { personId: c.personId, teamId: c.toTeamId, startYear: c.season, status: "APPROVED", proposalId, notes: `Joined for the ${c.season} season (in this universe).` } });
    await log.created("CrewChiefTenure", row);
    for (const e of await tx.raceEntry.findMany({ where: { teamId: c.toTeamId, crewChiefId: null, race: laterOpen(c.season) } })) {
      const ea = await tx.raceEntry.update({ where: { id: e.id }, data: { crewChiefId: c.personId } });
      await log.updated("RaceEntry", e, ea);
    }
  }
}

const JOB_INCLUDE = { team: { select: { name: true, slug: true, closedAfterYear: true } }, person: { select: { slug: true, firstName: true, lastName: true, suffix: true, deathDate: true } } } as const;

/** Approved jobs as they happen in this universe (see `jobsInUniverse`), of these people or of everyone. */
export async function universeJobs(client: Client, personIds?: string[]) {
  const rows = await client.crewChiefTenure.findMany({ where: { status: "APPROVED", personId: personIds ? { in: personIds } : { not: null } }, include: JOB_INCLUDE, orderBy: [{ startYear: "asc" }, { createdAt: "asc" }] });
  if (!rows.length) return rows;
  const last = await client.$queryRaw<{ teamId: string; year: number }[]>`
    SELECT e."teamId", max(s.year)::int AS year
    FROM "RaceEntry" e JOIN "Race" r ON r.id = e."raceId" JOIN "Season" s ON s.id = r."seasonId" JOIN "Series" x ON x.id = s."seriesId"
    WHERE x."isPremier" AND e."teamId" IS NOT NULL AND e."entryOutcome"::text <> 'WITHDRAWN'
    GROUP BY 1`;
  const alive = rows.filter((r) => !(r.person!.deathDate && r.person!.deathDate.getUTCFullYear() < r.startYear));
  return jobsInUniverse(alive, new Map(last.map((t) => [t.teamId, t.year])), new Map(rows.map((r) => [r.teamId, r.team.closedAfterYear])));
}

/** Each job's record by season in the races already run (published results). */
export async function universeRecords(client: Client, jobs: Awaited<ReturnType<typeof universeJobs>>, from = 0, to = 9999) {
  if (!jobs.length) return jobRecords([], []);
  const teamIds = [...new Set(jobs.map((j) => j.teamId))];
  const entries = await client.raceEntry.findMany({
    where: { teamId: { in: teamIds }, finishPosition: { not: null }, race: { resultsState: "PUBLISHED", season: { year: { gte: from, lte: to }, series: { isPremier: true } } } },
    select: { teamId: true, carNumber: true, finishPosition: true, race: { select: { season: { select: { year: true } } } } },
  });
  return jobRecords(
    jobs,
    entries.map((e) => ({ teamId: e.teamId!, year: e.race.season.year, carNumber: e.carNumber, finish: e.finishPosition! })),
  );
}

/**
 * Crew chiefs' ratings for `year`: the top-five share of the cars they ran in
 * this universe (published results) in the three seasons before. With
 * `notWith`, what he did with that team is left out: the rating he brought.
 */
export async function chiefRatings(client: Client, personIds: string[], year: number, notWith?: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!personIds.length) return out;
  // Everyone's jobs, since crew chiefs of one team share its cars.
  const jobs = (await universeJobs(client)).filter((t) => t.startYear < year && (t.endYear == null || t.endYear >= year - 3));
  const records = await universeRecords(client, jobs, year - 3, year - 1);
  const rec = new Map<string, ChiefRecord>();
  for (const t of jobs) {
    if (!personIds.includes(t.personId!) || t.teamId === notWith) continue;
    const r = rec.get(t.personId!) ?? { starts: 0, top5: 0, wins: 0 };
    for (const s of records.get(t.id)!.values()) {
      r.starts += s.starts;
      r.top5 += s.top5;
      r.wins += s.wins;
    }
    rec.set(t.personId!, r);
  }
  for (const [id, r] of rec) out.set(id, chiefRating(r));
  return out;
}

export interface ChiefCareerJob extends ChiefRecord { tenureId: string; personId: string; team: { slug: string; name: string }; from: number; to: number }

/**
 * Crew chiefs' careers in this universe: one line per job with the seasons
 * already run and what his cars did in them. Worked out from published
 * results every time, so a job approved after its seasons were run goes in
 * back to its start, and a changed or removed result changes the career.
 */
export async function chiefCareers(client: Client, personIds?: string[]): Promise<ChiefCareerJob[]> {
  const jobs = await universeJobs(client);
  const wanted = jobs.filter((j) => !personIds || personIds.includes(j.personId!));
  const teams = new Set(wanted.map((j) => j.teamId));
  const records = await universeRecords(client, jobs.filter((j) => teams.has(j.teamId)));
  return wanted.flatMap((j) => {
    const died = j.person!.deathDate?.getUTCFullYear() ?? Infinity;
    const seasons = [...records.get(j.id)!].filter(([y, r]) => r.starts > 0 && y <= died).sort((a, b) => a[0] - b[0]);
    if (!seasons.length) return [];
    const sum = (k: keyof ChiefRecord) => seasons.reduce((n, [, r]) => n + r[k], 0);
    return [{ tenureId: j.id, personId: j.personId!, team: { slug: j.team.slug, name: j.team.name }, from: seasons[0]![0], to: seasons.at(-1)![0], starts: sum("starts"), top5: sum("top5"), wins: sum("wins") }];
  });
}

/** Crew chiefs with a team going into the season after `year`, with their rating: those who may leave. Hiring the free ones is `proposeHirings`. */
export async function chiefsForOffseason(client: Client, year: number) {
  const season = year + 1;
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  // One who starts with the next season has only just been hired: left alone.
  const now = (await universeJobs(client)).filter((r) => r.startYear < season && (r.endYear == null || r.endYear >= season) && !(r.person!.deathDate && r.person!.deathDate <= yearEnd));
  const ratings = await chiefRatings(client, [...new Set(now.map((r) => r.personId!))], season);
  return [...new Map(now.map((r) => [r.personId!, r])).values()].map((r) => ({ id: r.personId!, name: displayName(r.person!), teamId: r.teamId, since: r.startYear, rating: ratings.get(r.personId!) ?? 0 }));
}
