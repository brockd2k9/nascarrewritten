import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { deathRipples, relationTo, STARTER_FAMILY_LINKS, type RippleOption } from "@/simulation/ripples";
import { audited, type Actor, type ChangeLog } from "./audit";
import { decideConsequence } from "./consequences";

/**
 * Ripple effects of approved deaths on the people and teams documented as
 * connected to the driver (the owner's request, 2026-12-22), and the family
 * register they follow. Every effect is the owner's choice.
 */

type Client = Tx | typeof db;
const nameSel = { id: true, firstName: true, lastName: true, suffix: true, deathDate: true } as const;

/** Raise the ripple questions of a death in `year` (once each; existing ones are kept). */
export async function raiseDeathRipples(tx: Tx, log: ChangeLog, personId: string, year: number): Promise<number> {
  const person = await tx.person.findUniqueOrThrow({ where: { id: personId }, select: nameSel });
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  const [owned, linksA, linksB] = await Promise.all([
    tx.teamOwnership.findMany({
      where: { personId, AND: [{ OR: [{ startDate: null }, { startDate: { lte: end } }] }, { OR: [{ endDate: null }, { endDate: { gte: start } }] }] },
      select: { team: { select: { id: true, name: true, closedAfterYear: true } } },
    }),
    tx.personLink.findMany({ where: { personAId: personId, status: "APPROVED" }, select: { type: true, personB: { select: nameSel } } }),
    tx.personLink.findMany({ where: { personBId: personId, status: "APPROVED" }, select: { type: true, personA: { select: nameSel } } }),
  ]);
  const relatives = [
    ...linksA.map((l) => ({ p: l.personB, relation: relationTo(l.type, true) })),
    ...linksB.map((l) => ({ p: l.personA, relation: relationTo(l.type, false) })),
  ].filter((r, i, all) => r.p.id !== personId && all.findIndex((x) => x.p.id === r.p.id) === i);
  const years = relatives.length
    ? await tx.raceEntry.findMany({
        where: { driverId: { in: relatives.map((r) => r.p.id) }, entryOutcome: { not: "WITHDRAWN" }, race: { season: { series: { isPremier: true } } } },
        select: { driverId: true, race: { select: { season: { select: { year: true } } } } },
      })
    : [];
  const specs = deathRipples({
    personId,
    name: displayName(person),
    year,
    teams: owned.map((o) => o.team).filter((t, i, all) => (t.closedAfterYear == null || t.closedAfterYear >= year) && all.findIndex((x) => x.id === t.id) === i),
    relatives: relatives.map((r) => ({
      id: r.p.id,
      name: displayName(r.p),
      relation: r.relation,
      alive: !r.p.deathDate || r.p.deathDate > end,
      entryYears: [...new Set(years.filter((e) => e.driverId === r.p.id).map((e) => e.race.season.year))],
    })),
  });
  let raised = 0;
  for (const s of specs) {
    if (await tx.rippleQuestion.findUnique({ where: { autoKey: s.autoKey }, select: { id: true } })) continue;
    const row = await tx.rippleQuestion.create({
      data: { ...s, options: s.options as unknown as Prisma.InputJsonValue, causeKind: "DEATH", causePersonId: personId, causeYear: year },
    });
    await log.created("RippleQuestion", row);
    raised++;
  }
  return raised;
}

/** Look for ripple effects of every death in the archive's simulated races (for deaths approved before this existed, or links added since). */
export async function scanDeathRipples(actor: Actor): Promise<number> {
  const deaths = await db.raceEntry.findMany({
    where: { finishStatusText: "Fatal accident", driverId: { not: null }, race: { resultsState: "PUBLISHED" } },
    select: { driverId: true, race: { select: { season: { select: { year: true } } } } },
  });
  if (!deaths.length) return 0;
  return audited(actor, "Looked for ripple effects of deaths", async (tx, log) => {
    let n = 0;
    for (const d of deaths) n += await raiseDeathRipples(tx, log, d.driverId!, d.race.season.year);
    return n;
  });
}

/** Choose an option: its change is proposed and approved (with its news), and the question is resolved. */
export async function decideRipple(actor: Actor, id: string, optionKey: string, note: string | null) {
  const q = await db.rippleQuestion.findUnique({ where: { id } });
  if (!q) throw new DomainError("That question no longer exists.");
  if (q.status !== "OPEN") throw new DomainError("That question is already decided.");
  const option = (q.options as unknown as RippleOption[]).find((o) => o.key === optionKey);
  if (!option) throw new DomainError("Choose one of the options.");
  let proposalId: string | null = null;
  if (option.change && option.kind) {
    const change = option.change;
    const created = await audited(actor, `Ripple effect: ${option.label}`, async (tx, log) => {
      const row = await tx.consequenceProposal.create({
        data: {
          kind: option.kind!,
          title: option.label,
          whatHappened: `${q.connection} ${q.title}`,
          rationale: `Chosen as a ripple effect${note ? `: ${note}` : "."}`,
          seasonYear: change.season,
          affectedYears: [change.season],
          personId: "driverId" in change ? change.driverId : "buyerId" in change ? change.buyerId : null,
          teamId: "teamId" in change ? (change.teamId ?? null) : null,
          payload: { ...change, source: "RIPPLE", rippleId: q.id },
        },
      });
      await log.created("ConsequenceProposal", row);
      return row;
    });
    proposalId = created.id;
    try {
      await decideConsequence(actor, created.id, "APPROVE", note);
    } catch (e) {
      await db.consequenceProposal.delete({ where: { id: created.id } }).catch(() => undefined);
      throw e;
    }
  }
  return audited(actor, `Ripple effect decided: ${q.title}`, async (tx, log) => {
    const after = await tx.rippleQuestion.update({ where: { id }, data: { status: "RESOLVED", chosenKey: option.key, note, resultProposalId: proposalId, decidedAt: new Date() } });
    await log.updated("RippleQuestion", q, after);
    return after;
  });
}

/** Open ripple questions bearing on any of these seasons. */
export async function openRipples(client: Client, years: number[]) {
  return client.rippleQuestion.findMany({ where: { status: "OPEN", year: { in: years } }, select: { id: true, title: true, year: true }, orderBy: { year: "asc" } });
}

// ── The family register ──

export async function createPersonLink(actor: Actor, d: { personAId: string; personBId: string; type: "PARENT_OF" | "SIBLING_OF" | "SPOUSE_OF"; source: string | null }) {
  if (d.personAId === d.personBId) throw new DomainError("Choose two different people.");
  const dup = await db.personLink.findFirst({ where: { OR: [{ personAId: d.personAId, personBId: d.personBId }, ...(d.type === "PARENT_OF" ? [] : [{ personAId: d.personBId, personBId: d.personAId, type: d.type }])] } });
  if (dup) throw new DomainError("These two people are already linked.");
  return audited(actor, "Added a family link", async (tx, log) => {
    const row = await tx.personLink.create({ data: { ...d, status: "APPROVED" } });
    await log.created("PersonLink", row);
    return row;
  });
}

/** Add the documented racing families whose people are in the register, as PROPOSED. */
export async function addStarterLinks(actor: Actor): Promise<number> {
  const slugs = [...new Set(STARTER_FAMILY_LINKS.flatMap((l) => [l.a, l.b]))];
  const people = new Map((await db.person.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } })).map((p) => [p.slug, p.id]));
  const existing = await db.personLink.findMany({ select: { personAId: true, personBId: true } });
  const has = (a: string, b: string) => existing.some((l) => (l.personAId === a && l.personBId === b) || (l.personAId === b && l.personBId === a));
  const todo = STARTER_FAMILY_LINKS.filter((l) => people.has(l.a) && people.has(l.b) && !has(people.get(l.a)!, people.get(l.b)!));
  if (!todo.length) return 0;
  await audited(actor, `Proposed ${todo.length} documented family links`, async (tx, log) => {
    for (const l of todo) {
      const row = await tx.personLink.create({ data: { personAId: people.get(l.a)!, personBId: people.get(l.b)!, type: l.type, source: l.source, status: "PROPOSED" } });
      await log.created("PersonLink", row);
    }
  });
  return todo.length;
}

export async function decidePersonLink(actor: Actor, id: string, status: "APPROVED" | "REJECTED") {
  const before = await db.personLink.findUnique({ where: { id } });
  if (!before) throw new DomainError("That link no longer exists.");
  return audited(actor, `${status === "APPROVED" ? "Approved" : "Rejected"} a family link`, async (tx, log) => {
    const after = await tx.personLink.update({ where: { id }, data: { status } });
    await log.updated("PersonLink", before, after);
  });
}

export async function deletePersonLink(actor: Actor, id: string) {
  const before = await db.personLink.findUnique({ where: { id } });
  if (!before) throw new DomainError("That link no longer exists.");
  return audited(actor, "Deleted a family link", async (tx, log) => {
    await tx.personLink.delete({ where: { id } });
    await log.deleted("PersonLink", before);
  });
}
