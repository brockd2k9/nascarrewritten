import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { sponsorSlug, starterSponsorList } from "@/simulation/sponsors";
import { audited, type Actor, type ChangeLog } from "./audit";

/**
 * The sponsor register and sponsors joining or leaving teams (the owner's
 * request, 2026-12-22). Only real companies, and the simulator only uses
 * those the owner approved.
 */

export interface SponsorInput {
  name: string;
  industry: string | null;
  firstYear: number;
  lastYear: number | null;
  source: string | null;
  notes: string | null;
}

/** A sponsor the owner adds is approved: the owner's own entry. */
export async function createSponsor(actor: Actor, d: SponsorInput) {
  if (d.lastYear != null && d.lastYear < d.firstYear) throw new DomainError("The last year is before the first year.");
  const slug = sponsorSlug(d.name);
  if (!slug) throw new DomainError("Give the sponsor's name.");
  if (await db.sponsor.findUnique({ where: { slug } })) throw new DomainError(`${d.name} is already in the register.`);
  return audited(actor, `Added sponsor ${d.name} to the register`, async (tx, log) => {
    const row = await tx.sponsor.create({ data: { ...d, slug, status: "APPROVED" } });
    await log.created("Sponsor", row);
    return row;
  });
}

/** Sponsors in the starter list not yet in the register. */
export async function starterSponsorsLeft() {
  const have = new Set((await db.sponsor.findMany({ select: { slug: true } })).map((s) => s.slug));
  return starterSponsorList().filter((s) => !have.has(sponsorSlug(s.name)));
}

/** Add the starter list (those not already in the register), each PROPOSED for the owner to check. */
export async function addStarterSponsors(actor: Actor): Promise<number> {
  const missing = await starterSponsorsLeft();
  if (!missing.length) return 0;
  await audited(
    actor,
    `Proposed ${missing.length} sponsors from the starter list`,
    async (tx, log) => {
      for (let i = 0; i < missing.length; i += 500) {
        const rows = await tx.sponsor.createManyAndReturn({
          data: missing.slice(i, i + 500).map((s) => ({ slug: sponsorSlug(s.name), name: s.name, industry: s.industry, firstYear: s.firstYear, lastYear: s.lastYear ?? null, source: s.source, status: "PROPOSED" as const })),
        });
        await log.createdMany("Sponsor", rows);
      }
    },
    { long: true },
  );
  return missing.length;
}

/** Approve every sponsor still proposed (the owner's bulk decision). */
export async function approveAllSponsors(actor: Actor): Promise<number> {
  const before = await db.sponsor.findMany({ where: { status: "PROPOSED" } });
  if (!before.length) return 0;
  await audited(
    actor,
    `Approved ${before.length} proposed sponsors`,
    async (tx, log) => {
      await tx.sponsor.updateMany({ where: { id: { in: before.map((s) => s.id) } }, data: { status: "APPROVED" } });
      const after = new Map((await tx.sponsor.findMany({ where: { id: { in: before.map((s) => s.id) } } })).map((s) => [s.id, s]));
      await log.updatedMany("Sponsor", before.map((b) => ({ before: b, after: after.get(b.id)! })));
    },
    { long: true },
  );
  return before.length;
}

export async function decideSponsor(actor: Actor, id: string, status: "APPROVED" | "REJECTED" | "PROPOSED") {
  const before = await db.sponsor.findUnique({ where: { id } });
  if (!before) throw new DomainError("That sponsor is no longer in the register.");
  return audited(actor, `${status === "APPROVED" ? "Approved" : status === "REJECTED" ? "Rejected" : "Reopened"} sponsor ${before.name}`, async (tx, log) => {
    const after = await tx.sponsor.update({ where: { id }, data: { status } });
    await log.updated("Sponsor", before, after);
  });
}

export async function deleteSponsor(actor: Actor, id: string) {
  const before = await db.sponsor.findUnique({ where: { id }, include: { _count: { select: { sponsorships: true } } } });
  if (!before) throw new DomainError("That sponsor is no longer in the register.");
  if (before._count.sponsorships) throw new DomainError(`${before.name} has backed a team; it cannot be deleted. Reject it instead.`);
  const { _count, ...row } = before;
  return audited(actor, `Deleted sponsor ${before.name}`, async (tx, log) => {
    await tx.sponsor.delete({ where: { id } });
    await log.deleted("Sponsor", row);
  });
}

/** Races from `season` on whose results are not published: the entries a sponsor change may touch. */
const laterOpen = (season: number): Prisma.RaceWhereInput => ({ season: { series: { isPremier: true }, year: { gte: season }, isLocked: false }, resultsState: { not: "PUBLISHED" } });

/** An approved sponsor backs the team from `season` on. */
export async function joinSponsor(tx: Tx, log: ChangeLog, teamId: string, sponsorId: string, season: number, proposalId: string | null) {
  const [team, sp] = await Promise.all([tx.team.findUniqueOrThrow({ where: { id: teamId } }), tx.sponsor.findUnique({ where: { id: sponsorId } })]);
  if (!sp) throw new DomainError("That sponsor is no longer in the register.");
  if (sp.status !== "APPROVED") throw new DomainError(`${sp.name} is not approved in the sponsor register.`);
  if (season < sp.firstYear) throw new DomainError(`${sp.name} is in the register from ${sp.firstYear}, not ${season}.`);
  if (sp.lastYear != null && season > sp.lastYear) throw new DomainError(`${sp.name}'s years as a team sponsor end with ${sp.lastYear}.`);
  if (team.closedAfterYear != null && team.closedAfterYear < season) throw new DomainError(`${team.name} closed after ${team.closedAfterYear}.`);
  const busy = await tx.teamSponsorship.findFirst({ where: { sponsorId, startYear: { lte: season }, OR: [{ endYear: null }, { endYear: { gte: season } }] }, include: { team: { select: { name: true } } } });
  if (busy) throw new DomainError(`${sp.name} already backs ${busy.team.name} in ${season}.`);
  const row = await tx.teamSponsorship.create({ data: { teamId, sponsorId, startYear: season, proposalId, notes: `Joined for the ${season} season (in this universe).` } });
  await log.created("TeamSponsorship", row);
  const entries = await tx.raceEntry.findMany({ where: { teamId, sponsor: null, race: laterOpen(season) } });
  for (const e of entries) {
    const after = await tx.raceEntry.update({ where: { id: e.id }, data: { sponsor: sp.name } });
    await log.updated("RaceEntry", e, after);
  }
}

/** The sponsor's backing of the team ends with the season before `season`. */
export async function leaveSponsor(tx: Tx, log: ChangeLog, teamId: string, sponsorId: string, season: number, proposalId: string | null) {
  const sp = await tx.sponsor.findUnique({ where: { id: sponsorId } });
  if (!sp) throw new DomainError("That sponsor is no longer in the register.");
  const row = await tx.teamSponsorship.findFirst({ where: { teamId, sponsorId, startYear: { lt: season }, OR: [{ endYear: null }, { endYear: { gte: season } }] } });
  if (!row) throw new DomainError(`${sp.name} does not back this team going into ${season}.`);
  const after = await tx.teamSponsorship.update({ where: { id: row.id }, data: { endYear: season - 1, endedByProposalId: proposalId, notes: [row.notes, `Left after the ${season - 1} season (in this universe).`].filter(Boolean).join("\n") } });
  await log.updated("TeamSponsorship", row, after);
  const entries = await tx.raceEntry.findMany({ where: { teamId, sponsor: sp.name, race: laterOpen(season) } });
  for (const e of entries) {
    const ea = await tx.raceEntry.update({ where: { id: e.id }, data: { sponsor: null } });
    await log.updated("RaceEntry", e, ea);
  }
}
