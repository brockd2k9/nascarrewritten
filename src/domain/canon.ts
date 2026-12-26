import "server-only";
import type { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db, type Db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type {
  completeSeasonSchema,
  decisionSchema,
  exceptionSchema,
  planItemSchema,
  researchSchema,
  seasonPlanSchema,
} from "@/lib/validation/canon";
import { ARCHIVE_FIRST_YEAR } from "@/lib/universe";
import { universeOf } from "@/editorial/analyze";
import { resolveRef } from "@/editorial/refs";
import { checkContinuity, type CheckResult } from "@/canon/continuity";
import { loadWorld } from "@/canon/world";
import { loadArchiveProgress } from "@/canon/progress";
import { audited, snapshot, type Actor } from "./audit";
import { createRow, deleteRow } from "./crud";

/**
 * Canon management: season plans (the established canon for a season),
 * their approval, final season approval, continuity runs and exceptions,
 * alternate-history decisions and research references.
 *
 * Nothing here changes results or statistics. Approving canon records a
 * decision; making the data agree with it is done through the existing
 * race, result and import tools, each of which is audited.
 */

// ───────────── season plans ─────────────

async function archiveYear(client: Db | Tx, year: number) {
  const u = await universeOf(client);
  if (year < ARCHIVE_FIRST_YEAR || year > u.lastCompletedYear) {
    throw new DomainError(`The archive covers ${ARCHIVE_FIRST_YEAR}–${u.lastCompletedYear}; ${year} is outside it.`);
  }
}

async function draftPlan(tx: Tx, year: number) {
  const plan = await tx.seasonPlan.findUnique({ where: { year } });
  if (!plan) throw new DomainError(`There is no plan for ${year} yet.`);
  if (plan.status === "APPROVED") throw new DomainError(`The ${year} canon is approved. Reopen it (with a reason) before changing it.`);
  return plan;
}

export async function saveSeasonPlan(actor: Actor, year: number, input: z.infer<typeof seasonPlanSchema>) {
  await archiveYear(db, year);
  return audited(actor, `Saved ${year} season plan`, async (tx, log) => {
    const before = await tx.seasonPlan.findUnique({ where: { year } });
    if (!before) {
      const row = await tx.seasonPlan.create({ data: { year, ...input } });
      await log.created("SeasonPlan", row);
      return row;
    }
    await draftPlan(tx, year);
    const after = await tx.seasonPlan.update({ where: { year }, data: input });
    await log.updated("SeasonPlan", before, after);
    return after;
  });
}

/**
 * Set one championship's planned order. `seriesId` null (the default) is the
 * premier series; another series' plan is kept apart and never touched here.
 */
export async function setPlanStandings(actor: Actor, year: number, rows: { position: number; personId: string }[], seriesId: string | null = null) {
  return audited(actor, `Set planned ${year} ${seriesId ? "Grand National " : ""}standings`, async (tx, log) => {
    const plan = await draftPlan(tx, year);
    const old = await tx.seasonPlanStanding.findMany({ where: { planId: plan.id, seriesId } });
    for (const o of old) await log.deleted("SeasonPlanStanding", o);
    await tx.seasonPlanStanding.deleteMany({ where: { planId: plan.id, seriesId } });
    for (const r of rows) {
      const row = await tx.seasonPlanStanding.create({ data: { planId: plan.id, seriesId, position: r.position, personId: r.personId } });
      await log.created("SeasonPlanStanding", row);
    }
  });
}

export async function addPlanItem(actor: Actor, year: number, input: z.infer<typeof planItemSchema>) {
  return audited(actor, `Added ${input.kind.toLowerCase()} to the ${year} plan`, async (tx, log) => {
    const plan = await draftPlan(tx, year);
    const count = await tx.seasonPlanItem.count({ where: { planId: plan.id } });
    const row = await tx.seasonPlanItem.create({ data: { planId: plan.id, sortOrder: count, ...input } });
    await log.created("SeasonPlanItem", row);
    return row;
  });
}

export async function deletePlanItem(actor: Actor, id: string) {
  return audited(actor, "Removed a plan item", async (tx, log) => {
    const item = await tx.seasonPlanItem.findUniqueOrThrow({ where: { id }, include: { plan: { select: { year: true } } } });
    await draftPlan(tx, item.plan.year);
    await tx.seasonPlanItem.delete({ where: { id } });
    await log.deleted("SeasonPlanItem", item);
  });
}

/**
 * Approve the plan as established canon. Requires a champion. Refused while
 * the continuity checker finds a planned driver ineligible for the season,
 * unless that finding has an approved exception.
 */
export async function approveSeasonPlan(actor: Actor, year: number, note: string | null) {
  return audited(
    actor,
    `Approved ${year} canon`,
    async (tx, log) => {
      const plan = await draftPlan(tx, year);
      const champion = await tx.seasonPlanStanding.findFirst({ where: { planId: plan.id, seriesId: null, position: 1 } });
      if (!champion) throw new DomainError("Decide the champion (position 1) before approving the canon. Leave anything not yet established blank.");
      const res = await runChecks(tx, year, year);
      const blocking = res.findings.filter((f) => !f.excepted && f.year === year && f.code === "PLANNED_DRIVER_INELIGIBLE");
      if (blocking.length) {
        throw new DomainError(
          `The plan conflicts with established records:\n${blocking.map((f) => `• ${f.message}`).join("\n")}\nCorrect the plan or the record, or approve a documented exception on the Continuity page.`,
        );
      }
      const after = await tx.seasonPlan.update({ where: { id: plan.id }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: actor.id } });
      await log.updated("SeasonPlan", plan, after);
      return after;
    },
    { reason: note },
  );
}

export async function reopenSeasonPlan(actor: Actor, year: number, reason: string) {
  if (!reason.trim()) throw new DomainError("Give a reason for reopening approved canon.");
  return audited(
    actor,
    `Reopened ${year} canon`,
    async (tx, log) => {
      const plan = await tx.seasonPlan.findUniqueOrThrow({ where: { year } });
      if (plan.completedAt) throw new DomainError(`The ${year} season is approved as complete. Reopen the season first.`);
      if (plan.status !== "APPROVED") throw new DomainError("The plan is not approved.");
      const after = await tx.seasonPlan.update({ where: { id: plan.id }, data: { status: "DRAFT", approvedAt: null, approvedById: null } });
      await log.updated("SeasonPlan", plan, after);
    },
    { reason },
  );
}

/**
 * Final approval: every required step of the population workflow must be
 * done, as computed from the records. Optionally locks the season through
 * the existing lock (which then protects its races and results).
 */
export async function completeSeason(actor: Actor, year: number, input: z.infer<typeof completeSeasonSchema>) {
  const { progress } = await loadArchiveProgress(db, { years: [year] });
  const p = progress.get(year)!;
  if (p.stage === "COMPLETE") throw new DomainError(`The ${year} season is already approved.`);
  if (!p.readyForApproval) throw new DomainError(`The ${year} season is not ready for approval. Open: ${p.blockers.join(", ")}.`);
  return audited(
    actor,
    `Approved the ${year} season as complete`,
    async (tx, log) => {
      const plan = await tx.seasonPlan.findUniqueOrThrow({ where: { year } });
      const after = await tx.seasonPlan.update({ where: { id: plan.id }, data: { completedAt: new Date(), completedById: actor.id, completionNote: input.completionNote } });
      await log.updated("SeasonPlan", plan, after);
      if (input.lock) {
        const season = await tx.season.findFirst({ where: { year, series: { isPremier: true } } });
        if (season && !season.isLocked) {
          const locked = await tx.season.update({ where: { id: season.id }, data: { isLocked: true, lockReason: `Approved as complete${input.completionNote ? `: ${input.completionNote}` : ""}`.slice(0, 500) } });
          await log.updated("Season", season, locked);
        }
      }
    },
    { reason: input.completionNote },
  );
}

/**
 * Approve several seasons at once, in year order: their plans as canon, or
 * the seasons as complete (never locked: locking stays a step on the season's
 * own page). Each season goes through approveSeasonPlan / completeSeason with
 * its own checks and ChangeSet; seasons that cannot be approved are reported
 * and the rest stay approved.
 */
export async function approveSeasons(actor: Actor, years: number[], what: "PLAN" | "COMPLETE", note: string | null) {
  const unique = [...new Set(years)].filter((y) => Number.isInteger(y)).sort((a, b) => a - b);
  if (!unique.length) throw new DomainError("Select at least one season.");
  const done: number[] = [];
  const failed: { year: number; message: string }[] = [];
  for (const year of unique) {
    try {
      if (what === "PLAN") await approveSeasonPlan(actor, year, note);
      else await completeSeason(actor, year, { completionNote: note, lock: false });
      done.push(year);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      failed.push({ year, message: e.message });
    }
  }
  return { done, failed };
}

export async function reopenSeasonCompletion(actor: Actor, year: number, reason: string) {
  if (!reason.trim()) throw new DomainError("Give a reason for reopening an approved season.");
  return audited(
    actor,
    `Reopened the ${year} season`,
    async (tx, log) => {
      const plan = await tx.seasonPlan.findUniqueOrThrow({ where: { year } });
      if (!plan.completedAt) throw new DomainError("The season is not approved as complete.");
      const after = await tx.seasonPlan.update({ where: { id: plan.id }, data: { completedAt: null, completedById: null, completionNote: null } });
      await log.updated("SeasonPlan", plan, after);
      // The season lock is left as it is: unlocking stays a separate, reasoned decision on the season record.
    },
    { reason },
  );
}

// ───────────── continuity ─────────────

async function runChecks(client: Db | Tx, yearFrom: number | null, yearTo: number | null): Promise<CheckResult> {
  // Sequential: this also runs inside approval transactions.
  const world = await loadWorld(client);
  const exceptions = await client.continuityException.findMany({ select: { findingKey: true } });
  return checkContinuity(world, { yearFrom, yearTo, exceptions: new Set(exceptions.map((e) => e.findingKey)) });
}

/** Check without recording anything. */
export const previewContinuity = (yearFrom: number | null, yearTo: number | null) => runChecks(db, yearFrom, yearTo);

/** Run the checker and keep the result (the season workspace reads the latest run). Changes no records. */
export async function runContinuity(actor: Actor, yearFrom: number | null, yearTo: number | null) {
  if (yearFrom != null && yearTo != null && yearTo < yearFrom) throw new DomainError("The last year must not be before the first.");
  const started = Date.now();
  const res = await runChecks(db, yearFrom, yearTo);
  return db.continuityRun.create({
    data: {
      yearFrom,
      yearTo,
      ranById: actor.id,
      errors: res.counts.errors,
      warnings: res.counts.warnings,
      infos: res.counts.infos,
      excepted: res.counts.excepted,
      durationMs: Date.now() - started,
      findings: res.findings as unknown as Prisma.InputJsonValue,
    },
  });
}

/** Record that a finding is an intended, documented exception. The finding must currently exist. */
export async function approveException(actor: Actor, input: z.infer<typeof exceptionSchema>) {
  const res = await runChecks(db, null, null);
  const finding = res.findings.find((f) => f.key === input.findingKey);
  if (!finding) throw new DomainError("That finding no longer appears. Run the checker again.");
  if (finding.excepted) throw new DomainError("That finding already has an approved exception.");
  return audited(
    actor,
    `Approved continuity exception: ${finding.code}`,
    async (tx, log) => {
      const row = await tx.continuityException.create({
        data: {
          findingKey: finding.key,
          ruleCode: finding.code,
          year: finding.year,
          summary: finding.message.slice(0, 1000),
          reason: input.reason,
          divergenceNoteId: input.divergenceNoteId,
          approvedById: actor.id,
        },
      });
      await log.created("ContinuityException", row);
      return row;
    },
    { reason: input.reason },
  );
}

export async function revokeException(actor: Actor, id: string, reason: string) {
  if (!reason.trim()) throw new DomainError("Give a reason for withdrawing the exception.");
  return audited(
    actor,
    "Withdrew a continuity exception",
    async (tx, log) => {
      const row = await tx.continuityException.findUniqueOrThrow({ where: { id } });
      await tx.continuityException.delete({ where: { id } });
      await log.deleted("ContinuityException", row);
    },
    { reason },
  );
}

// ───────────── alternate-history decisions ─────────────

export async function decideDivergence(actor: Actor, id: string, input: z.infer<typeof decisionSchema>) {
  if (input.decision !== "APPROVED" && !input.decisionNote) throw new DomainError("Give a reason when rejecting a decision or returning it to proposed.");
  return audited(
    actor,
    `${input.decision === "APPROVED" ? "Approved" : input.decision === "REJECTED" ? "Rejected" : "Reopened"} alternate-history decision`,
    async (tx, log) => {
      const before = await tx.divergenceNote.findUniqueOrThrow({ where: { id } });
      if (before.decision === input.decision) throw new DomainError(`The decision is already ${input.decision.toLowerCase()}.`);
      const after = await tx.divergenceNote.update({
        where: { id },
        data: { decision: input.decision, decisionNote: input.decisionNote, decidedAt: input.decision === "PROPOSED" ? null : new Date(), decidedById: input.decision === "PROPOSED" ? null : actor.id },
      });
      await log.updated("DivergenceNote", before, after);
      return after;
    },
    { reason: input.decisionNote },
  );
}

/**
 * Decide several divergence entries at once. Each goes through
 * decideDivergence on its own (its own checks and ChangeSet); ones that cannot
 * be decided are reported and the rest stay decided.
 */
export async function decideDivergences(actor: Actor, ids: string[], input: z.infer<typeof decisionSchema>) {
  const unique = [...new Set(ids)];
  if (!unique.length) throw new DomainError("Select at least one entry.");
  if (unique.length > 300) throw new DomainError("Select at most 300 entries at a time.");
  if (input.decision !== "APPROVED" && !input.decisionNote) throw new DomainError("Give a reason when rejecting entries. Nothing was changed.");
  const done: string[] = [];
  const failed: { id: string; title: string; message: string }[] = [];
  for (const id of unique) {
    try {
      await decideDivergence(actor, id, input);
      done.push(id);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      const r = await db.divergenceNote.findUnique({ where: { id }, select: { title: true } });
      failed.push({ id, title: r?.title ?? id, message: e.message });
    }
  }
  return { done, failed };
}

const LINK_FIELDS = new Set(["personId", "teamId", "trackId", "manufacturerId", "seasonId", "raceId"]);

export async function addDivergenceLink(actor: Actor, noteId: string, ref: string) {
  const r = await resolveRef(ref);
  if (!LINK_FIELDS.has(r.field)) throw new DomainError("Link a driver, team, track, manufacturer, season or race.");
  return audited(actor, `Linked ${r.label} to an alternate-history decision`, async (tx, log) => {
    const dup = await tx.divergenceLink.findFirst({ where: { noteId, [r.field]: r.id } });
    if (dup) throw new DomainError(`${r.label} is already linked.`);
    const row = await tx.divergenceLink.create({ data: { noteId, [r.field]: r.id } });
    await log.created("DivergenceLink", row);
    return row;
  });
}

export const removeDivergenceLink = (actor: Actor, id: string) => deleteRow(actor, "DivergenceLink", "divergenceLink", id, "Removed a decision link");

export interface Impact {
  years: number[];
  seasons: { year: number; plan: string | null; hasStandings: boolean; complete: boolean }[];
  documents: { id: string; title: string; kind: string; published: boolean; needsReview: boolean; why: string }[];
  timeline: { id: string; title: string; isPublic: boolean }[];
  storylines: { id: string; title: string; decision: string; startYear: number; endYear: number | null }[];
  records: number;
}

/**
 * What a decision touches: the seasons it affects, the standings and
 * records that depend on them, and the texts written about the linked
 * records. Identifies what needs review; never edits anything.
 */
export async function divergenceImpact(id: string): Promise<Impact> {
  const note = await db.divergenceNote.findUniqueOrThrow({
    where: { id },
    include: { links: { include: { race: { select: { seasonId: true, season: { select: { year: true } } } }, season: { select: { year: true } } } }, timelineEvents: { select: { id: true, title: true, isPublic: true } } },
  });
  const years = new Set<number>([...(note.year != null ? [note.year] : []), ...note.affectedYears]);
  for (const l of note.links) {
    if (l.season) years.add(l.season.year);
    if (l.race) years.add(l.race.season.year);
  }
  const pick = (f: "personId" | "teamId" | "trackId" | "manufacturerId" | "raceId" | "seasonId") => note.links.map((l) => l[f]).filter((v): v is string => !!v);
  const people = pick("personId");
  const teams = pick("teamId");
  const tracks = pick("trackId");
  const makes = pick("manufacturerId");
  const races = pick("raceId");
  const storylines = await db.storyline.findMany({
    where: { OR: [{ links: { some: { divergenceNoteId: id } } }, { beats: { some: { divergenceNoteId: id } } }] },
    select: { id: true, title: true, decision: true, startYear: true, endYear: true },
    orderBy: { startYear: "asc" },
  });
  const ys = [...years].sort((a, b) => a - b);
  const seasonRows = await db.season.findMany({ where: { year: { in: ys }, series: { isPremier: true } }, select: { id: true, year: true } });
  const seasonIds = [...new Set([...seasonRows.map((s) => s.id), ...pick("seasonId")])];
  const [plans, finals, docs, records] = await Promise.all([
    db.seasonPlan.findMany({ where: { year: { in: ys } }, select: { year: true, status: true, completedAt: true } }),
    db.standingsRow.groupBy({ by: ["seasonId"], where: { seasonId: { in: seasonIds }, isFinal: true }, _count: { _all: true } }),
    db.contentDocument.findMany({
      where: {
        OR: [
          { seasonId: { in: seasonIds } },
          { race: { seasonId: { in: seasonIds } } },
          { raceId: { in: races } },
          { personId: { in: people } },
          { teamId: { in: teams } },
          { trackId: { in: tracks } },
          { manufacturerId: { in: makes } },
          { relations: { some: { OR: [{ personId: { in: people } }, { teamId: { in: teams } }, { trackId: { in: tracks } }, { manufacturerId: { in: makes } }, { raceId: { in: races } }, { seasonId: { in: seasonIds } }] } } },
        ],
      },
      select: { id: true, title: true, kind: true, publishedRevisionId: true, needsReview: true, seasonId: true, raceId: true, personId: true, teamId: true, trackId: true, manufacturerId: true },
      orderBy: [{ kind: "asc" }, { title: "asc" }],
    }),
    db.recordEntry.count({ where: { OR: [{ seasonId: { in: seasonIds } }, { subjectId: { in: [...people, ...teams, ...makes] } }] } }),
  ]);
  const why = (d: (typeof docs)[number]) =>
    d.personId && people.includes(d.personId)
      ? "about a linked driver"
      : d.teamId && teams.includes(d.teamId)
        ? "about a linked team"
        : d.trackId && tracks.includes(d.trackId)
          ? "about a linked track"
          : d.manufacturerId && makes.includes(d.manufacturerId)
            ? "about a linked manufacturer"
            : d.raceId && races.includes(d.raceId)
              ? "about a linked race"
              : d.seasonId || d.raceId
                ? "covers an affected season"
                : "mentions a linked record";
  return {
    years: ys,
    seasons: ys.map((y) => {
      const p = plans.find((x) => x.year === y);
      const s = seasonRows.find((x) => x.year === y);
      return { year: y, plan: p ? p.status : null, hasStandings: !!s && finals.some((f) => f.seasonId === s.id), complete: !!p?.completedAt };
    }),
    documents: docs.map((d) => ({ id: d.id, title: d.title, kind: d.kind, published: !!d.publishedRevisionId, needsReview: d.needsReview, why: why(d) })),
    timeline: note.timelineEvents,
    storylines,
    records,
  };
}

/** Flag every published text the decision touches for editorial review (Phase 4 review flags). */
export async function flagDivergenceImpact(actor: Actor, id: string) {
  const note = await db.divergenceNote.findUniqueOrThrow({ where: { id }, select: { title: true, decision: true } });
  const impact = await divergenceImpact(id);
  const targets = impact.documents.filter((d) => d.published);
  if (!targets.length) throw new DomainError("No published texts are affected.");
  return audited(actor, `Flagged ${targets.length} text(s) for review: ${note.title}`, async (tx, log) => {
    let flagged = 0;
    for (const d of targets) {
      const reason = `Alternate-history decision "${note.title}" (${note.decision.toLowerCase()}) may affect this text.`.slice(0, 500);
      const open = await tx.contentReviewFlag.findFirst({ where: { documentId: d.id, resolvedAt: null, reason } });
      if (open) continue;
      const flag = await tx.contentReviewFlag.create({ data: { documentId: d.id, reason, details: snapshot([{ key: `divergence:${id}`, label: "Decision", before: null, after: note.title }]), changeSetId: log.changeSetId } });
      await log.created("ContentReviewFlag", flag);
      const before = await tx.contentDocument.findUniqueOrThrow({ where: { id: d.id } });
      if (!before.needsReview) {
        const after = await tx.contentDocument.update({ where: { id: d.id }, data: { needsReview: true } });
        await log.updated("ContentDocument", before, after);
      }
      flagged++;
    }
    return flagged;
  });
}

// ───────────── research references ─────────────

function researchData(input: z.infer<typeof researchSchema>) {
  const { published, ...rest } = input;
  return { ...rest, publishedDate: published?.date ?? null, publishedPrecision: published?.precision ?? "UNKNOWN" } as const;
}

export const createResearch = (actor: Actor, input: z.infer<typeof researchSchema>) =>
  createRow<{ id: string }>(actor, "ResearchReference", "researchReference", { ...researchData(input), createdById: actor.id }, `Research ${input.kind === "NOTE" ? "note" : "source"}: ${input.title}`);

export async function updateResearch(actor: Actor, id: string, input: z.infer<typeof researchSchema>, reason?: string | null) {
  return audited(
    actor,
    `Updated research: ${input.title}`,
    async (tx, log) => {
      const before = await tx.researchReference.findUniqueOrThrow({ where: { id } });
      const after = await tx.researchReference.update({ where: { id }, data: researchData(input) });
      await log.updated("ResearchReference", before, after);
      return after;
    },
    { reason },
  );
}

export const deleteResearch = (actor: Actor, id: string) => deleteRow(actor, "ResearchReference", "researchReference", id, "Deleted research reference");
