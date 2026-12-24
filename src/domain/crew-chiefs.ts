import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { chiefRating, isStarter, jobRecords, jobsInUniverse, STARTER_CREW_CHIEFS, starterEntries, starterJobs, type ChiefRecord, type StarterJob } from "@/simulation/crew-chiefs";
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

/**
 * Crew chiefs of the starter list not in the register yet, each with the team
 * he comes into the sport with. What he does after that is up to this
 * universe, so nobody already on record is offered again, whatever was
 * decided about him.
 */
export async function starterLeft(): Promise<{ add: (StarterJob & { teamId: string })[]; noTeam: number }> {
  const [teamRows, have] = await Promise.all([
    db.team.findMany({ where: { slug: { in: [...new Set(starterJobs().map((s) => s.team))] } }, select: { id: true, slug: true } }),
    db.crewChiefTenure.findMany({ select: { personSlug: true, person: { select: { slug: true } } } }),
  ]);
  const teams = new Map(teamRows.map((t) => [t.slug, t.id]));
  const onRecord = new Set(have.flatMap((h) => [h.person?.slug, h.personSlug]));
  const entries = starterEntries((t) => teams.has(t));
  return { add: entries.filter((s) => !onRecord.has(s.slug)).map((s) => ({ ...s, teamId: teams.get(s.team)! })), noTeam: STARTER_CREW_CHIEFS.length - entries.length };
}

/** Add the starter pairings, each PROPOSED for the owner to check. People not in the register are added only on approval. */
export async function addStarterCrewChiefs(actor: Actor): Promise<number> {
  const { add } = await starterLeft();
  if (!add.length) return 0;
  const people = new Map((await db.person.findMany({ where: { slug: { in: add.map((s) => s.slug) } }, select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  await audited(
    actor,
    `Proposed ${add.length} crew chief pairings from the starter list`,
    async (tx, log) => {
      const rows = await tx.crewChiefTenure.createManyAndReturn({
        data: add.map((s) => ({ personId: people.get(s.slug) ?? null, firstName: s.firstName, lastName: s.lastName, personSlug: s.slug, teamId: s.teamId, startYear: s.startYear, endYear: null, source: s.source, status: "PROPOSED" as const })),
      });
      await log.createdMany("CrewChiefTenure", rows);
    },
    { long: true },
  );
  return add.length;
}

/** Approve every pairing still proposed (the owner's bulk decision), adding the crew chiefs not yet in the people register. */
export async function approveAllTenures(actor: Actor): Promise<number> {
  const before = await db.crewChiefTenure.findMany({ where: { status: "PROPOSED" }, orderBy: [{ startYear: "asc" }, { createdAt: "asc" }] });
  if (!before.length) return 0;
  await audited(
    actor,
    `Approved ${before.length} proposed crew chief pairings`,
    async (tx, log) => {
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
  const who = before.firstName ? `${before.firstName} ${before.lastName}` : "crew chief";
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

/** Correct the years of a pairing (not one that an approved proposal made or ended). */
export async function updateTenure(actor: Actor, id: string, d: { startYear: number; endYear: number | null; source: string | null }) {
  if (d.endYear != null && d.endYear < d.startYear) throw new DomainError("The last season is before the first season.");
  const before = await db.crewChiefTenure.findUnique({ where: { id }, include: { team: { select: { name: true } }, person: true } });
  if (!before) throw new DomainError("That pairing is no longer in the register.");
  if (before.proposalId || before.endedByProposalId) throw new DomainError("This pairing was changed by an approved proposal; its years cannot be edited.");
  const { team, person, ...row } = before;
  const who = person ? displayName(person) : `${row.firstName} ${row.lastName}`;
  return audited(actor, `Changed ${who}'s years at ${team.name} to ${d.startYear}–${d.endYear ?? ""}`, async (tx, log) => {
    const after = await tx.crewChiefTenure.update({ where: { id }, data: d });
    await log.updated("CrewChiefTenure", row, after);
  });
}

/** Two names in the first starter list for one person. */
const SAME_PERSON: Record<string, string> = { "shelton-pittmann": "runt-pittman" };

/**
 * The first starter list had a row for every stretch of seasons its source
 * named. Join those rows into one per job, with the years of the present list
 * (the owner's request, 2026-12-24). Only rows still exactly as that list
 * made them are touched; `firstList` holds them as "person|team|first|last".
 * A joined job is approved if any part of it was.
 */
export async function joinFirstListRows(actor: Actor, firstList: Set<string>, commit = true): Promise<{ jobs: number; removed: number }> {
  const rows = (await db.crewChiefTenure.findMany({ where: { personSlug: { not: null } }, include: { team: { select: { slug: true } } }, orderBy: [{ startYear: "asc" }, { createdAt: "asc" }] })).map(({ team, ...row }) => ({ row, team: team.slug }));
  const moved = new Set(rows.filter((r) => r.row.proposalId || r.row.endedByProposalId).map((r) => `${r.row.personSlug}|${r.team}`));
  const jobs = starterJobs();
  const groups = new Map<StarterJob, (typeof rows)[number]["row"][]>();
  const gone: (typeof rows)[number]["row"][] = [];
  for (const { row, team } of rows) {
    const slug = row.personSlug!;
    if (!firstList.has(`${slug}|${team}|${row.startYear}|${row.endYear}`) || moved.has(`${slug}|${team}`)) continue;
    const job = jobs.find((j) => j.slug === (SAME_PERSON[slug] ?? slug) && j.team === team && j.startYear <= row.endYear! && j.endYear >= row.startYear);
    if (job) groups.set(job, [...(groups.get(job) ?? []), row]);
    else gone.push(row);
  }
  const people = new Map((await db.person.findMany({ where: { slug: { in: jobs.map((j) => j.slug) } }, select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  const change: { keep: (typeof gone)[number]; data: Prisma.CrewChiefTenureUncheckedUpdateInput }[] = [];
  for (const [job, parts] of groups) {
    const status = (["APPROVED", "PROPOSED", "REJECTED"] as const).find((s) => parts.some((p) => p.status === s))!;
    const keep = parts.find((p) => p.personSlug === job.slug) ?? parts[0]!;
    gone.push(...parts.filter((p) => p !== keep));
    const data = { personSlug: job.slug, firstName: job.firstName, lastName: job.lastName, personId: keep.personSlug === job.slug ? keep.personId : (people.get(job.slug) ?? null), startYear: job.startYear, endYear: job.endYear, source: job.source, status };
    if ((Object.keys(data) as (keyof typeof data)[]).some((k) => keep[k] !== data[k])) change.push({ keep, data });
  }
  const result = { jobs: change.length, removed: gone.length };
  if (!commit || (!change.length && !gone.length)) return result;
  await audited(
    actor,
    "Joined the crew chief register's rows into one per job",
    async (tx, log) => {
      for (const { keep, data } of change) {
        const after = await tx.crewChiefTenure.update({ where: { id: keep.id }, data });
        await log.updated("CrewChiefTenure", keep, after);
      }
      for (const row of gone) await log.deleted("CrewChiefTenure", row);
      await tx.crewChiefTenure.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } });
      // The second name of one person, added when its row was approved and used by nothing else.
      const spare = await tx.person.findMany({ where: { slug: { in: Object.keys(SAME_PERSON) }, roles: { equals: ["CREW_CHIEF"] }, crewChiefTenures: { none: {} }, entriesAsCrewChief: { none: {} }, entriesAsDriver: { none: {} }, ownerships: { none: {} }, content: { none: {} }, contentRelations: { none: {} }, mediaLinks: { none: {} }, consequences: { none: {} }, consequences2: { none: {} }, entriesSubstituted: { none: {} }, reliefStints: { none: {} }, pointsAdjustments: { none: {} }, cautionsInvolved: { none: {} }, timelineEvents: { none: {} }, timelineEvents2: { none: {} }, planStandings: { none: {} }, planItems: { none: {} }, planItems2: { none: {} }, relationshipsA: { none: {} }, relationshipsB: { none: {} } } });
      for (const p of spare) {
        await tx.person.delete({ where: { id: p.id } });
        await log.deleted("Person", p);
      }
    },
    { long: true, reason: "The owner's request" },
  );
  return result;
}

/**
 * The register used to hold every real-life job with its real-life end. Keep
 * only where each crew chief comes in, without an end, and drop the later
 * jobs: what he does next is up to this universe (the owner's rule,
 * 2026-12-24). Only rows still exactly as the starter list made them are
 * touched, and a rejected row stays rejected.
 */
export async function keepOnlyEntries(actor: Actor, commit = true): Promise<{ opened: number; removed: number }> {
  const list = new Set(starterJobs().map((j) => `${j.slug}|${j.team}|${j.startYear}|${j.endYear}`));
  const all = (await db.crewChiefTenure.findMany({ include: { team: { select: { slug: true } }, person: { select: { slug: true } } }, orderBy: [{ startYear: "asc" }, { createdAt: "asc" }] })).map(({ team, person, ...row }) => ({ row, who: person?.slug ?? row.personSlug, team: team.slug }));
  const open: (typeof all)[number]["row"][] = [];
  const gone: (typeof all)[number]["row"][] = [];
  const seen = new Set<string>();
  for (const { row, who, team } of all) {
    if (!who || row.status === "REJECTED") continue;
    const later = seen.has(who);
    seen.add(who);
    if (!isStarter(row) || row.endedByProposalId || !list.has(`${row.personSlug}|${team}|${row.startYear}|${row.endYear}`)) continue;
    (later ? gone : open).push(row);
  }
  const result = { opened: open.length, removed: gone.length };
  if (!commit || (!open.length && !gone.length)) return result;
  await audited(
    actor,
    "Took real-life careers out of the crew chief register",
    async (tx, log) => {
      await tx.crewChiefTenure.updateMany({ where: { id: { in: open.map((r) => r.id) } }, data: { endYear: null } });
      const after = new Map((await tx.crewChiefTenure.findMany({ where: { id: { in: open.map((r) => r.id) } } })).map((r) => [r.id, r]));
      for (const row of open) await log.updated("CrewChiefTenure", row, after.get(row.id)!);
      for (const row of gone) await log.deleted("CrewChiefTenure", row);
      await tx.crewChiefTenure.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } });
    },
    { long: true, reason: "The owner's rule: only what crew chiefs do in this universe matters" },
  );
  return result;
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
const laterOpen = (season: number): Prisma.RaceWhereInput => ({ season: { year: { gte: season }, isLocked: false }, resultsState: { not: "PUBLISHED" } });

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
  return (await universeRegister(client)).jobs.filter((r) => !personIds || personIds.includes(r.personId!));
}

/** The jobs that happen, and the approved crew chiefs who found no place at the team they were to come in with. */
async function universeRegister(client: Client) {
  // Everyone's, since a team's cars are shared out among its crew chiefs.
  const rows = await client.crewChiefTenure.findMany({ where: { status: "APPROVED", personId: { not: null } }, include: JOB_INCLUDE, orderBy: [{ startYear: "asc" }, { createdAt: "asc" }] });
  const cars = new Map<string, Map<number, number>>();
  if (rows.length) {
    const seasons = await client.$queryRaw<{ teamId: string; year: number; entries: number; races: number }[]>`
      SELECT e."teamId", s.year, count(*)::int AS entries, count(DISTINCT e."raceId")::int AS races
      FROM "RaceEntry" e JOIN "Race" r ON r.id = e."raceId" JOIN "Season" s ON s.id = r."seasonId" JOIN "Series" x ON x.id = s."seriesId"
      WHERE x."isPremier" AND e."teamId" IS NOT NULL AND e."entryOutcome"::text <> 'WITHDRAWN'
      GROUP BY 1, 2`;
    for (const c of seasons) cars.set(c.teamId, (cars.get(c.teamId) ?? new Map<number, number>()).set(c.year, Math.max(1, Math.round(c.entries / c.races))));
  }
  const alive = rows.filter((r) => !(r.person!.deathDate && r.person!.deathDate.getUTCFullYear() < r.startYear));
  const jobs = jobsInUniverse(alive, cars, new Map(rows.map((r) => [r.teamId, r.team.closedAfterYear])));
  const placed = new Set(jobs.map((j) => j.id));
  return { jobs, free: alive.filter((r) => !placed.has(r.id)) };
}

/** Each job's record by season in the races already run (published results). */
export async function universeRecords(client: Client, jobs: Awaited<ReturnType<typeof universeJobs>>, from = 0, to = 9999) {
  if (!jobs.length) return jobRecords([], []);
  const teamIds = [...new Set(jobs.map((j) => j.teamId))];
  const entries = await client.raceEntry.findMany({
    where: { teamId: { in: teamIds }, finishPosition: { not: null }, race: { resultsState: "PUBLISHED", season: { year: { gte: from, lte: to }, series: { isPremier: true } } } },
    select: { teamId: true, carNumber: true, finishPosition: true, race: { select: { season: { select: { year: true } } } } },
  });
  const slugs = new Map(jobs.map((j) => [j.teamId, j.team.slug]));
  return jobRecords(
    jobs.map((j) => ({ ...j, slug: j.person!.slug })),
    entries.map((e) => ({ teamId: e.teamId!, teamSlug: slugs.get(e.teamId!)!, year: e.race.season.year, carNumber: e.carNumber, finish: e.finishPosition! })),
  );
}

/**
 * Crew chiefs' ratings for `year`: the top-five share of the cars they ran in
 * this universe (published results) in the three seasons before.
 */
export async function chiefRatings(client: Client, personIds: string[], year: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!personIds.length) return out;
  // Everyone's jobs, since crew chiefs of one team share its cars.
  const jobs = (await universeJobs(client)).filter((t) => t.startYear < year && (t.endYear == null || t.endYear >= year - 3));
  const records = await universeRecords(client, jobs, year - 3, year - 1);
  const rec = new Map<string, ChiefRecord>();
  for (const t of jobs) {
    if (!personIds.includes(t.personId!)) continue;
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

/** Approved crew chiefs at the end of `year`: their team going into the next season (null = free), rating and any later register pairing. */
export async function chiefsForOffseason(client: Client, year: number) {
  const season = year + 1;
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const living = (r: { startYear: number; person: { deathDate: Date | null } | null }) => r.startYear <= season + 10 && !(r.person!.deathDate && r.person!.deathDate <= yearEnd);
  const register = await universeRegister(client);
  const rows = register.jobs.filter(living);
  const byPerson = new Map<string, typeof rows>();
  for (const r of rows) byPerson.set(r.personId!, [...(byPerson.get(r.personId!) ?? []), r]);
  const ratings = await chiefRatings(client, [...byPerson.keys()], season);
  // A crew chief who came into the sport lately and found no place is free too.
  const free = register.free.filter((r) => living(r) && r.startYear <= season && r.startYear >= year - 4);
  const out: { id: string; name: string; teamId: string | null; since: number | null; rating: number; laterTenure: { teamName: string; startYear: number } | null }[] = [];
  for (const [id, list] of byPerson) {
    const now = list.find((t) => t.startYear <= season && (t.endYear == null || t.endYear >= season));
    // A pairing that starts with the next season is history's own move: left alone.
    if (now && now.startYear === season) continue;
    const past = list.filter((t) => t.endYear != null && t.endYear <= year);
    // A free crew chief: one who worked as one in the last five seasons.
    if (!now && !past.some((t) => t.endYear! >= year - 4) && !free.some((f) => f.personId === id)) continue;
    const later = list.find((t) => t.startYear > season);
    out.push({ id, name: displayName(list[0]!.person!), teamId: now?.teamId ?? null, since: now?.startYear ?? null, rating: ratings.get(id) ?? 0, laterTenure: later ? { teamName: later.team.name, startYear: later.startYear } : null });
  }
  for (const f of free) if (!byPerson.has(f.personId!)) out.push({ id: f.personId!, name: displayName(f.person!), teamId: null, since: null, rating: 0, laterTenure: null });
  return out;
}
