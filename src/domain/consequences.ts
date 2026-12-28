import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { universeOf } from "@/editorial/analyze";
import { ATTRIBUTE_BY_KEY, periodsOverlap } from "@/simulation/attributes";
import { refreshStorylineArticleSafely } from "./storyline-news";
import { publishProposalNewsSafely } from "./universe-news";
import { measureByKey } from "@/simulation/safety";
import { audited, type Actor } from "./audit";
import { nonPremierSeriesOf, racesOf, seriesSeasonTitle } from "./beat-series";
import { applyLineupChange, LINEUP_KINDS, lineupChangeSchema } from "./silly-season";

/**
 * Consequence review. Every development the simulator proposes — and any an
 * administrator records by hand — waits here until it is approved,
 * rejected, modified, deferred or sent for research. Approval is one audited
 * ChangeSet. It applies only what the simulation layer owns (relationship
 * events, new relationships, ratings) and lineup changes for races still to
 * be run (see silly-season.ts); any other development that would change the
 * archive (a title, a team change without a lineup change…) becomes a PROPOSED decision in
 * Decisions & Divergence for the canon workflow. Locked or completed seasons
 * are never touched: such a conflict blocks approval.
 */

export interface Conflict {
  level: "blocking" | "warning";
  year: number;
  message: string;
}

export async function consequenceConflicts(client: Tx | typeof db, years: number[]): Promise<Conflict[]> {
  const out: Conflict[] = [];
  const u = await universeOf(client);
  for (const year of [...new Set(years)].sort()) {
    const season = await client.season.findFirst({ where: { year, series: { isPremier: true } }, select: { isLocked: true, status: true, races: { where: { resultsState: "PUBLISHED" }, select: { id: true }, take: 1 } } });
    const plan = await client.seasonPlan.findUnique({ where: { year }, select: { status: true, completedAt: true } });
    if (season?.isLocked) out.push({ level: "blocking", year, message: `The ${year} season is locked. Unlock it (with a reason) before anything about it can change.` });
    if (plan?.completedAt) out.push({ level: "blocking", year, message: `${year} has been approved as complete. Reopen its completion (with a reason) first.` });
    else if (plan?.status === "APPROVED") out.push({ level: "warning", year, message: `${year} has approved canon. Approval does not change the plan; reflect it there through the canon workflow if adopted.` });
    if (season?.races.length) out.push({ level: "warning", year, message: `${year} has published results. Nothing here changes them.` });
    if (year > u.currentYear) out.push({ level: "blocking", year, message: `${year} is after the universe date.` });
  }
  return out;
}

const relationshipChangePayload = z.object({ relationshipId: z.string(), tensionDelta: z.number().int().min(-50).max(50), respectDelta: z.number().int().min(-50).max(50).default(0), year: z.number().int(), eventTitle: z.string().max(300) });
const newRelationshipPayload = z.object({
  type: z.enum(["RIVALRY", "RESPECTFUL_RIVALRY", "PERSONAL_FEUD", "TEAMMATES", "FORMER_TEAMMATES", "FRIENDS", "MENTORSHIP", "PROFESSIONAL_RESPECT", "COMPETITIVE_TENSION", "OTHER"]),
  driverAId: z.string(),
  driverBId: z.string(),
  mutual: z.boolean(),
  intensity: z.number().int().min(1).max(100).nullable(),
  tension: z.number().int().min(1).max(100).nullable(),
  respect: z.number().int().min(1).max(100).nullable(),
  startYear: z.number().int(),
  storylineId: z.string().nullable().optional(),
});
const storylineBeatPayload = z.object({
  storylineId: z.string(),
  year: z.number().int(),
  title: z.string().min(1).max(300),
  description: z.string().max(4000).nullable().optional(),
  raceId: z.string().nullable().optional(),
});
const safetyPayload = z.object({
  key: z.string().refine((k) => !!measureByKey(k), "Not a safety measure the simulator knows."),
  name: z.string().min(1).max(200),
  description: z.string().min(1).max(2000),
  year: z.number().int().min(1949).max(2200),
  factor: z.number().gt(0).lte(1),
  personId: z.string().nullable().optional(),
  raceId: z.string().nullable().optional(),
  reason: z.string().max(2000).nullable().optional(),
});
const ratingPayload = z.object({
  subjectType: z.enum(["DRIVER", "TEAM", "MANUFACTURER", "TRACK_LAYOUT"]),
  subjectId: z.string(),
  attribute: z.string(),
  value: z.number().int().min(1).max(100),
  seasonFrom: z.number().int(),
});

const PAYLOAD_SCHEMA = { RELATIONSHIP_CHANGE: relationshipChangePayload, NEW_RELATIONSHIP: newRelationshipPayload, RATING_CHANGE: ratingPayload, STORYLINE_BEAT: storylineBeatPayload, SAFETY_MEASURE: safetyPayload } as const;
const SIM_LAYER = new Set(Object.keys(PAYLOAD_SCHEMA));

export const consequenceEditSchema = z.object({
  title: z.string().min(1).max(300),
  whatHappened: z.string().min(1).max(8000),
  rationale: z.string().min(1).max(8000),
  immediateEffects: z.string().max(8000).nullable(),
  futureEffects: z.string().max(8000).nullable(),
  editorialNotes: z.string().max(8000).nullable(),
  affectedYears: z.array(z.number().int().min(1948).max(2200)).min(1, "Name at least one season"),
  payload: z.record(z.string(), z.unknown()).nullable(),
});
export type ConsequenceEdit = z.infer<typeof consequenceEditSchema>;

export const manualConsequenceSchema = consequenceEditSchema.extend({
  kind: z.enum(["RELATIONSHIP_CHANGE", "NEW_RELATIONSHIP", "RATING_CHANGE", "DRIVER_TEAM_CHANGE", "DRIVER_RETIREMENT", "TEAM_ENTRY", "TEAM_CLOSURE", "MANUFACTURER_CHANGE", "CHAMPIONSHIP_IMPACT", "DISCIPLINARY", "STORYLINE_BEAT", "SAFETY_MEASURE", "TEAM_SALE", "SPONSORSHIP", "RULE_CHANGE", "TRACK_CHANGE", "CREW_CHIEF_CHANGE", "OTHER"]),
  personId: z.string().nullable(),
  person2Id: z.string().nullable(),
});

function checkPayload(kind: string, payload: unknown) {
  const schema = LINEUP_KINDS.has(kind) ? lineupChangeSchema : PAYLOAD_SCHEMA[kind as keyof typeof PAYLOAD_SCHEMA];
  if (!schema) return null;
  const p = schema.safeParse(payload);
  if (!p.success) throw new DomainError(`The change to apply is incomplete or invalid for this kind: ${p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return p.data;
}

/** An administrator records a development by hand (it still needs approval). */
export async function createConsequence(actor: Actor, input: z.infer<typeof manualConsequenceSchema>) {
  if (input.payload) checkPayload(input.kind, input.payload);
  return audited(actor, `Recorded consequence: ${input.title}`, async (tx, log) => {
    const row = await tx.consequenceProposal.create({
      data: { ...input, payload: input.payload ? (input.payload as Prisma.InputJsonValue) : Prisma.DbNull, seasonYear: Math.min(...input.affectedYears) },
    });
    await log.created("ConsequenceProposal", row);
    return row;
  });
}

const OPEN = ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] as const;

/** Modify a proposal before deciding it. */
export async function modifyConsequence(actor: Actor, id: string, input: ConsequenceEdit, reason: string | null) {
  return audited(
    actor,
    `Modified consequence: ${input.title}`,
    async (tx, log) => {
      const before = await tx.consequenceProposal.findUniqueOrThrow({ where: { id } });
      if (!(OPEN as readonly string[]).includes(before.status)) throw new DomainError(`This proposal is ${before.status.toLowerCase()}; it can no longer be modified.`);
      if (input.payload) checkPayload(before.kind, input.payload);
      const after = await tx.consequenceProposal.update({
        where: { id },
        data: { ...input, payload: input.payload ? (input.payload as Prisma.InputJsonValue) : Prisma.DbNull, seasonYear: Math.min(...input.affectedYears) },
      });
      await log.updated("ConsequenceProposal", before, after);
      return after;
    },
    { reason },
  );
}

export type ConsequenceAction = "APPROVE" | "REJECT" | "DEFER" | "REQUEST_RESEARCH";

export async function decideConsequence(actor: Actor, id: string, action: ConsequenceAction, note: string | null) {
  if ((action === "REJECT" || action === "REQUEST_RESEARCH" || action === "DEFER") && !note) {
    throw new DomainError(action === "REQUEST_RESEARCH" ? "Say what research is needed." : action === "DEFER" ? "Say why it is deferred and until when." : "Give a reason for rejecting it.");
  }
  const status = action === "APPROVE" ? "APPROVED" : action === "REJECT" ? "REJECTED" : action === "DEFER" ? "DEFERRED" : "RESEARCH_REQUESTED";
  const result = await audited(
    actor,
    `Consequence ${status.toLowerCase().replace("_", " ")}`,
    async (tx, log) => {
      const before = await tx.consequenceProposal.findUniqueOrThrow({ where: { id }, include: { run: { select: { status: true, title: true } } } });
      if (!(OPEN as readonly string[]).includes(before.status)) throw new DomainError(`This proposal has already been ${before.status.toLowerCase()}.`);
      if (before.status === status) throw new DomainError(`It is already ${status.toLowerCase().replace("_", " ")}.`);
      const { run, ...prev } = before;
      let divergenceNoteId: string | null = null;
      if (action === "APPROVE") {
        if (run && run.status !== "APPROVED") throw new DomainError(`The simulation that proposed this ("${run.title}") has not been approved. Review and approve the simulation first.`);
        const conflicts = await consequenceConflicts(tx, before.affectedYears);
        const blocking = conflicts.filter((c) => c.level === "blocking");
        if (blocking.length) throw new DomainError(`Conflict: ${blocking.map((c) => c.message).join(" ")} Nothing was changed.`);
        divergenceNoteId = await apply(tx, log, actor, before);
      }
      // Conditional update: a second approval finds nothing to change.
      const n = await tx.consequenceProposal.updateMany({
        where: { id, status: before.status },
        data: { status, decisionNote: note, decidedAt: new Date(), decidedById: actor.id, appliedChangeSetId: action === "APPROVE" ? log.changeSetId : null, divergenceNoteId },
      });
      if (n.count !== 1) throw new DomainError("This proposal was decided by someone else a moment ago.");
      const after = await tx.consequenceProposal.findUniqueOrThrow({ where: { id } });
      await log.updated("ConsequenceProposal", prev, after);
      return after;
    },
    // Lineup changes touch a whole season's entries but no results: no rebuild, only the longer time limit.
    { reason: note, rebuildStats: async () => false },
  );
  // A beat added to an approved storyline: its news article is rewritten.
  if (result.kind === "STORYLINE_BEAT" && result.status === "APPROVED") {
    await refreshStorylineArticleSafely(actor, (result.payload as { storylineId?: string } | null)?.storylineId);
  }
  // An adopted safety rule, or a retirement, is news.
  if (result.status === "APPROVED") await publishProposalNewsSafely(actor, result.id);
  return result;
}

/**
 * Decide several proposals at once. Each one goes through decideConsequence
 * on its own (its own checks and its own ChangeSet), in the order given, so
 * one that cannot be decided leaves the others decided and is reported.
 */
export async function decideConsequences(actor: Actor, ids: string[], action: ConsequenceAction, note: string | null) {
  if (!ids.length) throw new DomainError("Select at least one proposal.");
  if (ids.length > 300) throw new DomainError("Select at most 300 proposals at a time.");
  const done: string[] = [];
  const failed: { id: string; title: string; message: string }[] = [];
  for (const id of [...new Set(ids)]) {
    try {
      await decideConsequence(actor, id, action, note);
      done.push(id);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      // An action that needs a note fails the same way for every proposal: report it once.
      if (!done.length && !note && action !== "APPROVE") throw e;
      const row = await db.consequenceProposal.findUnique({ where: { id }, select: { title: true } });
      failed.push({ id, title: row?.title ?? id, message: e.message });
    }
  }
  return { done, failed };
}

type ProposalRow = Awaited<ReturnType<typeof db.consequenceProposal.findUniqueOrThrow>>;

/** Apply an approved proposal. Returns the proposed decision created for archive-level kinds. */
async function apply(tx: Tx, log: Parameters<Parameters<typeof audited>[2]>[1], actor: Actor, p: ProposalRow): Promise<string | null> {
  if (SIM_LAYER.has(p.kind) && !p.payload) throw new DomainError("This proposal has no change to apply. Modify it to add one, or reject it.");
  if (p.kind === "RELATIONSHIP_CHANGE") {
    const d = checkPayload(p.kind, p.payload) as z.infer<typeof relationshipChangePayload>;
    const rel = await tx.driverRelationship.findUnique({ where: { id: d.relationshipId } });
    if (!rel || rel.decision !== "APPROVED") throw new DomainError("The relationship is no longer approved; this change cannot be applied.");
    if (d.year < rel.startYear || (rel.endYear != null && d.year > rel.endYear)) throw new DomainError(`The relationship does not run in ${d.year}.`);
    const ev = await tx.driverRelationshipEvent.create({
      data: { relationshipId: rel.id, year: d.year, title: d.eventTitle, description: `${p.title}\n\n${p.whatHappened}`.slice(0, 4000), tensionDelta: d.tensionDelta, respectDelta: d.respectDelta, basis: "ALTERNATE_HISTORY", consequenceId: p.id },
    });
    await log.created("DriverRelationshipEvent", ev);
    return null;
  }
  if (p.kind === "NEW_RELATIONSHIP") {
    const d = checkPayload(p.kind, p.payload) as z.infer<typeof newRelationshipPayload>;
    const existing = await tx.driverRelationship.findFirst({
      where: { decision: { not: "REJECTED" }, type: d.type, OR: [{ driverAId: d.driverAId, driverBId: d.driverBId }, { driverAId: d.driverBId, driverBId: d.driverAId }] },
    });
    if (existing) throw new DomainError("These drivers already have a relationship of this kind. Modify the proposal to change that one instead.");
    const people = await tx.person.findMany({ where: { id: { in: [d.driverAId, d.driverBId] } }, select: { id: true } });
    if (people.length !== 2) throw new DomainError("Both drivers must exist in the register.");
    if (d.storylineId && !(await tx.storyline.findUnique({ where: { id: d.storylineId }, select: { id: true } }))) throw new DomainError("The storyline it belongs to no longer exists. Modify the proposal to remove it.");
    const rel = await tx.driverRelationship.create({
      data: {
        ...d,
        status: "ACTIVE",
        basis: "ALTERNATE_HISTORY",
        decision: "APPROVED",
        decisionNote: `Approved alternate-history development (consequence: ${p.title}).`,
        decidedAt: new Date(),
        decidedById: actor.id,
        notes: `Created by an approved consequence proposal.\n\n${p.whatHappened}`.slice(0, 8000),
      },
    });
    await log.created("DriverRelationship", rel);
    return null;
  }
  if (p.kind === "STORYLINE_BEAT") {
    const d = checkPayload(p.kind, p.payload) as z.infer<typeof storylineBeatPayload>;
    const story = await tx.storyline.findUnique({ where: { id: d.storylineId }, select: { id: true, decision: true } });
    if (!story) throw new DomainError("The storyline no longer exists.");
    if (story.decision === "REJECTED") throw new DomainError("The storyline has been rejected; a beat cannot be added to it.");
    const race = d.raceId ? await tx.race.findUnique({ where: { id: d.raceId }, select: { id: true } }) : null;
    // The newsroom's recap documents it: the race recap, or the season recap for a season beat.
    const doc = race
      ? await tx.contentDocument.findFirst({ where: { kind: "RACE_RECAP", raceId: race.id }, select: { id: true } })
      : await tx.contentDocument.findFirst({ where: { kind: "SEASON_SUMMARY", season: { year: d.year, series: { isPremier: true } } }, select: { id: true } });
    const last = await tx.storylineBeat.aggregate({ where: { storylineId: story.id, year: d.year }, _max: { sortOrder: true } });
    // A Grand National season's chapter says so, beside the Cup chapter of the same year.
    const run = !race && p.runId ? await tx.simulationRun.findUnique({ where: { id: p.runId }, select: { raceId: true, inputSnapshot: true } }) : null;
    const title = run ? seriesSeasonTitle(d.title, d.year, await nonPremierSeriesOf(racesOf(run), tx)) : d.title;
    const beat = await tx.storylineBeat.create({
      data: { storylineId: story.id, year: d.year, title, description: d.description ?? null, raceId: race?.id ?? null, documentId: doc?.id ?? null, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    });
    await log.created("StorylineBeat", beat);
    return null;
  }
  if (p.kind === "SAFETY_MEASURE") {
    const d = checkPayload(p.kind, p.payload) as z.infer<typeof safetyPayload>;
    const had = await tx.safetyMeasure.findUnique({ where: { key: d.key } });
    if (had) throw new DomainError(`"${had.name}" was already adopted (from ${had.year}). Reject this proposal.`);
    const m = await tx.safetyMeasure.create({ data: { key: d.key, name: d.name, description: d.description, year: d.year, factor: d.factor, reason: d.reason ?? null, personId: d.personId ?? null, raceId: d.raceId ?? null, proposalId: p.id } });
    await log.created("SafetyMeasure", m);
    return null;
  }
  if (p.kind === "RATING_CHANGE") {
    const d = checkPayload(p.kind, p.payload) as z.infer<typeof ratingPayload>;
    if (!ATTRIBUTE_BY_KEY.has(`${d.subjectType}:${d.attribute}`)) throw new DomainError(`"${d.attribute}" is not a rating for this kind of record.`);
    const rows = await tx.simRating.findMany({ where: { subjectType: d.subjectType, subjectId: d.subjectId, attribute: d.attribute } });
    // It holds until the next rating already on file: later seasons are never changed by approving this one.
    const later = rows.filter((r) => r.seasonFrom > d.seasonFrom).map((r) => r.seasonFrom);
    const seasonTo = later.length ? Math.min(...later) - 1 : null;
    for (const r of rows) {
      if (r.seasonFrom > d.seasonFrom || !periodsOverlap(r, { seasonFrom: d.seasonFrom, seasonTo })) continue;
      if (r.seasonFrom === d.seasonFrom) {
        if (r.basis !== "ESTIMATED") throw new DomainError(`A value from ${r.seasonFrom} already exists for this attribute; edit that rating instead.`);
        await tx.simRating.delete({ where: { id: r.id } });
        await log.deleted("SimRating", r);
        continue;
      }
      const upd = await tx.simRating.update({ where: { id: r.id }, data: { seasonTo: d.seasonFrom - 1 } });
      await log.updated("SimRating", r, upd);
    }
    const field = d.subjectType === "DRIVER" ? "personId" : d.subjectType === "TEAM" ? "teamId" : d.subjectType === "MANUFACTURER" ? "manufacturerId" : "layoutId";
    const row = await tx.simRating.create({
      data: { subjectType: d.subjectType, subjectId: d.subjectId, [field]: d.subjectId, attribute: d.attribute, value: d.value, seasonFrom: d.seasonFrom, seasonTo, basis: "ALTERNATE_HISTORY", explanation: `Approved consequence: ${p.title}`, consequenceId: p.id, createdById: actor.id },
    });
    await log.created("SimRating", row);
    return null;
  }
  if (LINEUP_KINDS.has(p.kind) && p.payload) {
    const change = checkPayload(p.kind, p.payload) as z.infer<typeof lineupChangeSchema>;
    // The season checked for conflicts must be the season that changes.
    if (!p.affectedYears.includes(change.season)) throw new DomainError(`The change applies to ${change.season}, which is not among the seasons affected. Modify the proposal so they agree.`);
    await applyLineupChange(tx, log, change, p.id);
    return null;
  }
  // Archive-level development: a proposed decision for the canon workflow. No archive record changes.
  const note = await tx.divergenceNote.create({
    data: {
      title: p.title.slice(0, 300),
      year: p.seasonYear,
      alternateOutcome: p.whatHappened,
      rationale: `Proposed by the Simulation Center and approved for canon review.\n\n${p.rationale}`,
      consequences: p.immediateEffects,
      longTermConsequences: p.futureEffects,
      affectedYears: p.affectedYears,
      status: "ALTERED",
      decision: "PROPOSED",
    },
  });
  await log.created("DivergenceNote", note);
  for (const personId of [p.personId, p.person2Id].filter((x): x is string => !!x)) {
    const link = await tx.divergenceLink.create({ data: { noteId: note.id, personId } });
    await log.created("DivergenceLink", link);
  }
  return note.id;
}

export async function consequenceLabel(p: { personId: string | null; person2Id: string | null }) {
  const people = await db.person.findMany({ where: { id: { in: [p.personId, p.person2Id].filter((x): x is string => !!x) } }, select: { firstName: true, lastName: true, suffix: true } });
  return people.map(displayName).join(" – ");
}
