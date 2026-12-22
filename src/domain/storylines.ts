import "server-only";
import type { z } from "zod";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import type { decisionSchema, storylineBeatSchema, storylineSchema } from "@/lib/validation/canon";
import { ARCHIVE_FIRST_YEAR } from "@/lib/universe";
import { universeOf } from "@/editorial/analyze";
import { resolveRef } from "@/editorial/refs";
import { audited, type Actor } from "./audit";
import { deleteRow } from "./crud";
import { refreshStorylineArticleSafely } from "./storyline-news";

/**
 * Storylines: rivalries, career/team threads and news developments that run
 * across seasons. They are how canon carries forward from one season to the
 * next. Nothing here writes a consequence: every beat is entered by an
 * administrator (or approved from a simulation's proposal), and the tools only
 * point out what needs attention. An approved storyline has a news article on
 * the public site, rewritten after each change here (storyline-news.ts).
 */

async function checkYears(startYear: number, endYear: number | null) {
  const u = await universeOf(db);
  for (const y of [startYear, endYear]) {
    if (y != null && (y < ARCHIVE_FIRST_YEAR || y > u.lastCompletedYear)) throw new DomainError(`The archive covers ${ARCHIVE_FIRST_YEAR}–${u.lastCompletedYear}; ${y} is outside it.`);
  }
}

export async function createStoryline(actor: Actor, input: z.infer<typeof storylineSchema>) {
  await checkYears(input.startYear, input.endYear);
  return audited(actor, `Proposed storyline: ${input.title}`, async (tx, log) => {
    const row = await tx.storyline.create({ data: input });
    await log.created("Storyline", row);
    return row;
  });
}

export async function updateStoryline(actor: Actor, id: string, input: z.infer<typeof storylineSchema>, reason?: string | null) {
  await checkYears(input.startYear, input.endYear);
  const result = await audited(
    actor,
    `Updated storyline: ${input.title}`,
    async (tx, log) => {
      const before = await tx.storyline.findUniqueOrThrow({ where: { id }, include: { beats: { select: { year: true } } } });
      if (before.decision === "APPROVED" && !reason) throw new DomainError("This storyline is approved canon. Give a reason for the change.");
      const outside = before.beats.find((b) => b.year < input.startYear || (input.endYear != null && b.year > input.endYear));
      if (outside) throw new DomainError(`A beat in ${outside.year} falls outside ${input.startYear}–${input.endYear ?? "open"}. Move or remove it first.`);
      const { beats: _b, ...prev } = before;
      const after = await tx.storyline.update({ where: { id }, data: input });
      await log.updated("Storyline", prev, after);
      return after;
    },
    { reason },
  );
  await refreshStorylineArticleSafely(actor, id);
  return result;
}

export async function decideStoryline(actor: Actor, id: string, input: z.infer<typeof decisionSchema>) {
  if (input.decision !== "APPROVED" && !input.decisionNote) throw new DomainError("Give a reason when rejecting a storyline or returning it to proposed.");
  const result = await audited(
    actor,
    `${input.decision === "APPROVED" ? "Approved" : input.decision === "REJECTED" ? "Rejected" : "Reopened"} storyline`,
    async (tx, log) => {
      const before = await tx.storyline.findUniqueOrThrow({ where: { id } });
      if (before.decision === input.decision) throw new DomainError(`The storyline is already ${input.decision.toLowerCase()}.`);
      const after = await tx.storyline.update({
        where: { id },
        data: { decision: input.decision, decisionNote: input.decisionNote, decidedAt: input.decision === "PROPOSED" ? null : new Date(), decidedById: input.decision === "PROPOSED" ? null : actor.id },
      });
      await log.updated("Storyline", before, after);
      return after;
    },
    { reason: input.decisionNote },
  );
  await refreshStorylineArticleSafely(actor, id);
  return result;
}

/**
 * Decide several storylines at once. Each goes through decideStoryline on its
 * own (its own checks, ChangeSet and news refresh); ones that cannot be decided
 * are reported and the rest stay decided.
 */
export async function decideStorylines(actor: Actor, ids: string[], input: z.infer<typeof decisionSchema>) {
  const unique = [...new Set(ids)];
  if (!unique.length) throw new DomainError("Select at least one storyline.");
  if (unique.length > 300) throw new DomainError("Select at most 300 storylines at a time.");
  if (input.decision !== "APPROVED" && !input.decisionNote) throw new DomainError("Give a reason when rejecting storylines. Nothing was changed.");
  const done: string[] = [];
  const failed: { id: string; title: string; message: string }[] = [];
  for (const id of unique) {
    try {
      await decideStoryline(actor, id, input);
      done.push(id);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      const r = await db.storyline.findUnique({ where: { id }, select: { title: true } });
      failed.push({ id, title: r?.title ?? id, message: e.message });
    }
  }
  return { done, failed };
}

export async function deleteStoryline(actor: Actor, id: string) {
  await deleteRow(actor, "Storyline", "storyline", id, "Deleted storyline");
  await refreshStorylineArticleSafely(actor, id);
}

export async function addStorylineLink(actor: Actor, storylineId: string, ref: string, role: string | null) {
  const r = await resolveRef(ref);
  const result = await audited(actor, `Linked ${r.label} to a storyline`, async (tx, log) => {
    const dup = await tx.storylineLink.findFirst({ where: { storylineId, [r.field]: r.id } });
    if (dup) throw new DomainError(`${r.label} is already linked.`);
    const row = await tx.storylineLink.create({ data: { storylineId, role, [r.field]: r.id } });
    await log.created("StorylineLink", row);
    return row;
  });
  await refreshStorylineArticleSafely(actor, storylineId);
  return result;
}

export async function linkStorylineDecision(actor: Actor, storylineId: string, divergenceNoteId: string) {
  const result = await audited(actor, "Linked a decision to a storyline", async (tx, log) => {
    const dup = await tx.storylineLink.findFirst({ where: { storylineId, divergenceNoteId } });
    if (dup) throw new DomainError("That decision is already linked.");
    const row = await tx.storylineLink.create({ data: { storylineId, divergenceNoteId, role: "decision" } });
    await log.created("StorylineLink", row);
    return row;
  });
  await refreshStorylineArticleSafely(actor, storylineId);
  return result;
}

export async function removeStorylineLink(actor: Actor, id: string) {
  const row = await db.storylineLink.findUnique({ where: { id }, select: { storylineId: true } });
  await deleteRow(actor, "StorylineLink", "storylineLink", id, "Removed a storyline link");
  await refreshStorylineArticleSafely(actor, row?.storylineId);
}

export async function addStorylineBeat(actor: Actor, storylineId: string, input: z.infer<typeof storylineBeatSchema>) {
  const s = await db.storyline.findUniqueOrThrow({ where: { id: storylineId }, select: { title: true, startYear: true, endYear: true } });
  if (input.year < s.startYear || (s.endYear != null && input.year > s.endYear)) {
    throw new DomainError(`"${s.title}" runs ${s.startYear}–${s.endYear ?? "open"}; a beat in ${input.year} is outside it.`);
  }
  await checkYears(input.year, null);
  let raceId: string | null = null;
  let documentId: string | null = null;
  if (input.ref) {
    const r = await resolveRef(input.ref);
    if (r.field === "raceId") raceId = r.id;
    else if (r.field === "documentId") documentId = r.id;
    else throw new DomainError("A beat is documented by a race (race:YEAR/slug) or a text (document:slug).");
  }
  const result = await audited(actor, `Storyline beat ${input.year}: ${input.title}`, async (tx, log) => {
    const max = await tx.storylineBeat.aggregate({ where: { storylineId, year: input.year }, _max: { sortOrder: true } });
    const row = await tx.storylineBeat.create({
      data: {
        storylineId,
        year: input.year,
        title: input.title,
        description: input.description,
        raceId,
        documentId,
        divergenceNoteId: input.divergenceNoteId,
        timelineEventId: input.timelineEventId,
        sortOrder: (max._max.sortOrder ?? -1) + 1,
      },
    });
    await log.created("StorylineBeat", row);
    return row;
  });
  await refreshStorylineArticleSafely(actor, storylineId);
  return result;
}

export async function deleteStorylineBeat(actor: Actor, id: string) {
  const row = await db.storylineBeat.findUnique({ where: { id }, select: { storylineId: true } });
  await deleteRow(actor, "StorylineBeat", "storylineBeat", id, "Removed a storyline beat");
  await refreshStorylineArticleSafely(actor, row?.storylineId);
}

// ───────────── carry-forward ─────────────

export interface CarryStoryline {
  id: string;
  title: string;
  kind: string;
  decision: string;
  startYear: number;
  endYear: number | null;
  lastBeat: { year: number; title: string } | null;
  beatThisYear: boolean;
  inPlan: boolean;
}
export interface CarryRecord {
  kind: "person" | "team" | "manufacturer" | "track";
  id: string;
  label: string;
  /** Later seasons in which the record appears (results or plans). */
  years: number[];
}
export interface CarryForward {
  inDecisions: { id: string; title: string; year: number | null }[];
  inStorylines: CarryStoryline[];
  outDecisions: { id: string; title: string; laterYears: number[] }[];
  outStorylines: CarryStoryline[];
  laterRecords: CarryRecord[];
}

/**
 * What a season inherits from earlier seasons and what it hands on to later
 * ones: approved decisions and open storylines, and the later seasons in which
 * this season's planned people, teams, makes and tracks appear. Read-only:
 * a list of things to keep consistent, never generated consequences.
 */
export async function carryForward(year: number): Promise<CarryForward> {
  const [decisions, storylines, plan] = await Promise.all([
    db.divergenceNote.findMany({
      where: { decision: "APPROVED", OR: [{ year }, { affectedYears: { has: year } }] },
      select: { id: true, title: true, year: true, affectedYears: true },
      orderBy: { year: "asc" },
    }),
    db.storyline.findMany({
      where: { decision: { not: "REJECTED" }, startYear: { lte: year }, OR: [{ endYear: null }, { endYear: { gte: year } }] },
      include: { beats: { select: { year: true, title: true }, orderBy: [{ year: "asc" }, { sortOrder: "asc" }] } },
      orderBy: [{ startYear: "asc" }, { title: "asc" }],
    }),
    db.seasonPlan.findUnique({
      where: { year },
      select: {
        standings: { select: { personId: true } },
        items: { select: { storylineId: true, personId: true, person2Id: true, teamId: true, manufacturerId: true, trackId: true } },
      },
    }),
  ]);
  const planned = new Set(plan?.items.map((i) => i.storylineId).filter(Boolean) as string[]);
  const asCarry = (s: (typeof storylines)[number]): CarryStoryline => {
    const before = s.beats.filter((b) => b.year < year);
    const last = before[before.length - 1] ?? null;
    return {
      id: s.id,
      title: s.title,
      kind: s.kind,
      decision: s.decision,
      startYear: s.startYear,
      endYear: s.endYear,
      lastBeat: last,
      beatThisYear: s.beats.some((b) => b.year === year),
      inPlan: planned.has(s.id),
    };
  };

  const ids = { person: new Set<string>(), team: new Set<string>(), manufacturer: new Set<string>(), track: new Set<string>() };
  for (const s of plan?.standings ?? []) ids.person.add(s.personId);
  for (const i of plan?.items ?? []) {
    if (i.personId) ids.person.add(i.personId);
    if (i.person2Id) ids.person.add(i.person2Id);
    if (i.teamId) ids.team.add(i.teamId);
    if (i.manufacturerId) ids.manufacturer.add(i.manufacturerId);
    if (i.trackId) ids.track.add(i.trackId);
  }
  const later = { season: { year: { gt: year }, series: { isPremier: true } } };
  const [entries, races, laterPlans, people, teams, makes, tracks] = await Promise.all([
    db.raceEntry.findMany({
      where: { race: later, OR: [{ driverId: { in: [...ids.person] } }, { teamId: { in: [...ids.team] } }, { manufacturerId: { in: [...ids.manufacturer] } }] },
      select: { driverId: true, teamId: true, manufacturerId: true, race: { select: { season: { select: { year: true } } } } },
    }),
    db.race.findMany({ where: { ...later, trackId: { in: [...ids.track] } }, select: { trackId: true, season: { select: { year: true } } } }),
    db.seasonPlan.findMany({
      where: { year: { gt: year } },
      select: { year: true, standings: { select: { personId: true } }, items: { select: { personId: true, person2Id: true, teamId: true, manufacturerId: true, trackId: true } } },
    }),
    db.person.findMany({ where: { id: { in: [...ids.person] } }, select: { id: true, firstName: true, lastName: true, suffix: true } }),
    db.team.findMany({ where: { id: { in: [...ids.team] } }, select: { id: true, name: true } }),
    db.manufacturer.findMany({ where: { id: { in: [...ids.manufacturer] } }, select: { id: true, name: true } }),
    db.track.findMany({ where: { id: { in: [...ids.track] } }, select: { id: true, name: true } }),
  ]);
  const years = new Map<string, Set<number>>();
  const note = (k: string, id: string | null | undefined, y: number, set: Set<string>) => {
    if (!id || !set.has(id)) return;
    const key = `${k}:${id}`;
    if (!years.has(key)) years.set(key, new Set());
    years.get(key)!.add(y);
  };
  for (const e of entries) {
    const y = e.race.season.year;
    note("person", e.driverId, y, ids.person);
    note("team", e.teamId, y, ids.team);
    note("manufacturer", e.manufacturerId, y, ids.manufacturer);
  }
  for (const r of races) note("track", r.trackId, r.season.year, ids.track);
  for (const p of laterPlans) {
    for (const s of p.standings) note("person", s.personId, p.year, ids.person);
    for (const i of p.items) {
      note("person", i.personId, p.year, ids.person);
      note("person", i.person2Id, p.year, ids.person);
      note("team", i.teamId, p.year, ids.team);
      note("manufacturer", i.manufacturerId, p.year, ids.manufacturer);
      note("track", i.trackId, p.year, ids.track);
    }
  }
  const rec = (kind: CarryRecord["kind"], id: string, label: string): CarryRecord => ({ kind, id, label, years: [...(years.get(`${kind}:${id}`) ?? [])].sort((a, b) => a - b) });
  const laterRecords = [
    ...people.map((p) => rec("person", p.id, displayName(p))),
    ...teams.map((t) => rec("team", t.id, t.name)),
    ...makes.map((m) => rec("manufacturer", m.id, m.name)),
    ...tracks.map((t) => rec("track", t.id, t.name)),
  ].sort((a, b) => b.years.length - a.years.length || a.label.localeCompare(b.label));

  return {
    inDecisions: decisions.filter((d) => d.year != null && d.year < year).map((d) => ({ id: d.id, title: d.title, year: d.year })),
    inStorylines: storylines.filter((s) => s.startYear < year).map(asCarry),
    outDecisions: decisions.map((d) => ({ id: d.id, title: d.title, laterYears: d.affectedYears.filter((y) => y > year).sort((a, b) => a - b) })).filter((d) => d.laterYears.length),
    outStorylines: storylines.filter((s) => s.endYear == null || s.endYear > year).map(asCarry),
    laterRecords,
  };
}
