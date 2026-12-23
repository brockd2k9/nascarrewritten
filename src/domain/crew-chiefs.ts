import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { chiefRating, STARTER_CREW_CHIEFS, type ChiefRecord } from "@/simulation/crew-chiefs";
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

/** Starter pairings whose team is in the register and that are not there yet. */
export async function starterLeft(): Promise<{ add: typeof STARTER_CREW_CHIEFS; noTeam: number }> {
  const teams = new Map((await db.team.findMany({ where: { slug: { in: STARTER_CREW_CHIEFS.map((s) => s.team) } }, select: { id: true, slug: true } })).map((t) => [t.slug, t.id]));
  const have = await db.crewChiefTenure.findMany({ select: { teamId: true, startYear: true, personSlug: true, person: { select: { slug: true } } } });
  const key = (slug: string, teamId: string, start: number) => `${slug}|${teamId}|${start}`;
  const taken = new Set(have.map((h) => key(h.person?.slug ?? h.personSlug ?? "", h.teamId, h.startYear)));
  const add = STARTER_CREW_CHIEFS.filter((s) => teams.has(s.team) && !taken.has(key(s.slug, teams.get(s.team)!, s.startYear)));
  return { add, noTeam: STARTER_CREW_CHIEFS.filter((s) => !teams.has(s.team)).length };
}

/** Add the starter pairings, each PROPOSED for the owner to check. People not in the register are added only on approval. */
export async function addStarterCrewChiefs(actor: Actor): Promise<number> {
  const { add } = await starterLeft();
  if (!add.length) return 0;
  const teams = new Map((await db.team.findMany({ where: { slug: { in: add.map((s) => s.team) } }, select: { id: true, slug: true } })).map((t) => [t.slug, t.id]));
  const people = new Map((await db.person.findMany({ where: { slug: { in: add.map((s) => s.slug) } }, select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  await audited(actor, `Proposed ${add.length} crew chief pairings from the starter list`, async (tx, log) => {
    for (const s of add) {
      const row = await tx.crewChiefTenure.create({
        data: { personId: people.get(s.slug) ?? null, firstName: s.firstName, lastName: s.lastName, personSlug: s.slug, teamId: teams.get(s.team)!, startYear: s.startYear, endYear: s.endYear, source: s.source, status: "PROPOSED" },
      });
      await log.created("CrewChiefTenure", row);
    }
  });
  return add.length;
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
const inForce = (year: number) => ({ startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] });

/** A crew chief leaves `fromTeamId` after the season before `season` and/or joins `toTeamId` for `season`. */
export async function moveCrewChief(tx: Tx, log: ChangeLog, c: { season: number; personId: string; fromTeamId: string | null; toTeamId: string | null }, proposalId: string | null) {
  if (!c.fromTeamId && !c.toTeamId) throw new DomainError("Choose the team the crew chief leaves or joins.");
  const person = await tx.person.findUnique({ where: { id: c.personId } });
  if (!person) throw new DomainError("That person is no longer in the register.");
  const name = displayName(person);
  if (person.deathDate && person.deathDate < new Date(Date.UTC(c.season, 0, 1))) throw new DomainError(`${name} died before ${c.season}.`);
  if (c.fromTeamId) {
    const row = await tx.crewChiefTenure.findFirst({ where: { personId: c.personId, teamId: c.fromTeamId, status: "APPROVED", startYear: { lt: c.season }, OR: [{ endYear: null }, { endYear: { gte: c.season } }] } });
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
    const busy = await tx.crewChiefTenure.findFirst({ where: { personId: c.personId, status: "APPROVED", ...inForce(c.season) }, include: { team: { select: { name: true } } } });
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

/**
 * Crew chiefs' ratings for `year`: the top-five share of the cars their teams
 * ran in this universe (published results) in the three seasons before.
 */
export async function chiefRatings(client: Client, personIds: string[], year: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!personIds.length) return out;
  const from = year - 3;
  const tenures = await client.crewChiefTenure.findMany({ where: { personId: { in: personIds }, status: "APPROVED", startYear: { lte: year - 1 }, OR: [{ endYear: null }, { endYear: { gte: from } }] }, select: { personId: true, teamId: true, startYear: true, endYear: true } });
  if (!tenures.length) return out;
  const entries = await client.raceEntry.findMany({
    where: { teamId: { in: [...new Set(tenures.map((t) => t.teamId))] }, finishPosition: { not: null }, race: { resultsState: "PUBLISHED", season: { year: { gte: from, lte: year - 1 }, series: { isPremier: true } } } },
    select: { teamId: true, finishPosition: true, race: { select: { season: { select: { year: true } } } } },
  });
  const rec = new Map<string, ChiefRecord>();
  for (const t of tenures) {
    const r = rec.get(t.personId!) ?? { starts: 0, top5: 0, wins: 0 };
    for (const e of entries) {
      const y = e.race.season.year;
      if (e.teamId !== t.teamId || y < t.startYear || (t.endYear != null && y > t.endYear)) continue;
      r.starts++;
      if (e.finishPosition! <= 5) r.top5++;
      if (e.finishPosition === 1) r.wins++;
    }
    rec.set(t.personId!, r);
  }
  for (const [id, r] of rec) out.set(id, chiefRating(r));
  return out;
}

/** Approved crew chiefs at the end of `year`: their team going into the next season (null = free), rating and any later register pairing. */
export async function chiefsForOffseason(client: Client, year: number) {
  const season = year + 1;
  const rows = await client.crewChiefTenure.findMany({
    where: { status: "APPROVED", personId: { not: null }, startYear: { lte: season + 10 }, person: { OR: [{ deathDate: null }, { deathDate: { gt: new Date(Date.UTC(year, 11, 31)) } }] } },
    select: { personId: true, teamId: true, startYear: true, endYear: true, team: { select: { name: true } }, person: { select: { firstName: true, lastName: true, suffix: true } } },
    orderBy: { startYear: "asc" },
  });
  const byPerson = new Map<string, typeof rows>();
  for (const r of rows) byPerson.set(r.personId!, [...(byPerson.get(r.personId!) ?? []), r]);
  const ratings = await chiefRatings(client, [...byPerson.keys()], season);
  const out: { id: string; name: string; teamId: string | null; since: number | null; rating: number; laterTenure: { teamName: string; startYear: number } | null }[] = [];
  for (const [id, list] of byPerson) {
    const now = list.find((t) => t.startYear <= season && (t.endYear == null || t.endYear >= season));
    // A pairing that starts with the next season is history's own move: left alone.
    if (now && now.startYear === season) continue;
    const past = list.filter((t) => t.endYear != null && t.endYear <= year);
    // A free crew chief: one who worked as one in the last five seasons.
    if (!now && !past.some((t) => t.endYear! >= year - 4)) continue;
    const later = list.find((t) => t.startYear > season);
    out.push({ id, name: displayName(list[0]!.person!), teamId: now?.teamId ?? null, since: now?.startYear ?? null, rating: ratings.get(id) ?? 0, laterTenure: later ? { teamName: later.team.name, startYear: later.startYear } : null });
  }
  return out;
}
