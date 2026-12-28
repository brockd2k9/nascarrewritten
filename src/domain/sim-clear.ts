import "server-only";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import { CLEARED_NOTE } from "./stale-beats";
import { audited, type Actor, type ChangeLog } from "./audit";

/**
 * Take a simulated season back out of the archive so it can be simulated
 * again: the administrator's request of December 27, 2026 (clear the 1989
 * simulation). Everything the entered simulations wrote for the season is
 * undone, in one ChangeSet:
 *
 * - every race they entered loses its results and result facts (positions,
 *   laps, lap leaders, cautions, pole, margin) and is scheduled again with no
 *   results; entries stay on the entry list (withdrawn ones stay withdrawn);
 * - the articles written from those results are unpublished (kept, not
 *   deleted), and storylines they proposed that nobody has acted on are
 *   withdrawn;
 * - the runs are archived, and their consequence proposals still waiting for
 *   a decision are declined, since the results they came from are gone;
 * - the season is no longer complete; statistics are rebuilt.
 *
 * - a death a cleared run recorded is undone: the driver's death date and
 *   place go back to what they were, the later entries withdrawn for it race
 *   again, the relationships it ended resume, and the ripple questions it
 *   raised are removed (with any proposal they made that is still waiting);
 *
 * Refused when the season is locked, when a later season already has
 * results, or when a ripple of a death led to a proposal that was approved.
 * Approved proposals and storylines stay and are counted in the result.
 */

export interface ClearedSeason {
  year: number;
  runs: number;
  races: number;
  entries: number;
  articles: number;
  storylines: number;
  proposalsDeclined: number;
  approvedKept: { proposals: number; storylines: number };
  /** Drivers whose death in a cleared run was undone. */
  deathsUndone: string[];
}

const RESET_ENTRY = {
  entryOutcome: "UNKNOWN" as const,
  qualifyingPosition: null,
  qualifyingSpeedMph: null,
  qualifyingTimeSec: null,
  startPosition: null,
  finishPosition: null,
  lapsCompleted: null,
  lapsLed: null,
  intervalSeconds: null,
  ledLap: null,
  finishStatusText: null,
  finishStatusCategory: null,
  prizeMoney: null,
};

const RESET_RACE = {
  status: "SCHEDULED" as const,
  resultsState: "NOT_ENTERED" as const,
  resultsPublishedAt: null,
  actualLaps: null,
  actualDistanceMiles: null,
  shortenedReason: null,
  cautions: null,
  cautionLaps: null,
  leadChanges: null,
  leaders: null,
  marginOfVictory: null,
  marginLaps: null,
  marginSeconds: null,
  averageSpeedMph: null,
  durationSeconds: null,
  poleEntryId: null,
  poleNotAwarded: false,
  mostLapsLedEntryId: null,
  lapLeadersComplete: false,
  fastestLapEntryId: null,
  fastestLapTimeSec: null,
  fastestLapSpeedMph: null,
  fastestLapNumber: null,
};

export async function clearSimulatedSeason(actor: Actor, seasonId: string, reason: string, summary?: string): Promise<ClearedSeason> {
  if (!reason.trim()) throw new DomainError("Give a reason for clearing the season.");
  const season = await db.season.findUniqueOrThrow({ where: { id: seasonId }, select: { id: true, year: true, seriesId: true, isLocked: true } });
  if (season.isLocked) throw new DomainError(`The ${season.year} season is locked. Unlock it (with a reason) first.`);

  const raceIds = new Set((await db.race.findMany({ where: { seasonId }, select: { id: true } })).map((r) => r.id));
  const runs = await db.simulationRun.findMany({
    where: { appliedAt: { not: null }, status: "APPROVED", OR: [{ seasonId }, { raceId: { in: [...raceIds] } }] },
    select: { id: true, title: true, inputSnapshot: true, report: true },
  });
  const mine = runs.filter((r) => ((r.inputSnapshot as unknown as SimulationSnapshot | null)?.races ?? []).some((x) => x.config.archiveRaceId && raceIds.has(x.config.archiveRaceId)));
  if (!mine.length) throw new DomainError(`No simulation of ${season.year} is in the archive.`);

  const fatal = new Map<string, string>();
  for (const r of mine) for (const x of (r.report as unknown as SimulationReport | null)?.races ?? []) for (const c of x.results) if (c.fatal && c.personId) fatal.set(c.personId, c.driverName);

  const laterResults = await db.race.count({ where: { season: { seriesId: season.seriesId, year: { gt: season.year } }, resultsState: "PUBLISHED" } });
  if (laterResults) throw new DomainError(`A later season already has results (${laterResults} races). Seasons after ${season.year} were simulated from these results, so nothing was cleared.`);

  const runIds = mine.map((r) => r.id);
  const simulated = new Set(mine.flatMap((r) => ((r.inputSnapshot as unknown as SimulationSnapshot).races ?? []).map((x) => x.config.archiveRaceId).filter((id): id is string => !!id && raceIds.has(id))));

  return audited(
    actor,
    summary ?? `Cleared the ${season.year} simulation from the archive so the season can be simulated again`,
    async (tx, log) => {
      const out: ClearedSeason = { year: season.year, runs: mine.length, races: 0, entries: 0, articles: 0, storylines: 0, proposalsDeclined: 0, approvedKept: { proposals: 0, storylines: 0 }, deathsUndone: [] };

      out.deathsUndone = await undoDeaths(tx, log, mine.map((r) => r.id), fatal);

      for (const raceId of simulated) {
        const race = await tx.race.findUniqueOrThrow({ where: { id: raceId }, include: { entries: true, cautionPeriods: { include: { involved: true } }, leadSegments: true } });
        // Links to entries go first, then positions, so nothing collides.
        const { entries, cautionPeriods, leadSegments, ...raceBefore } = race;
        for (const seg of leadSegments) {
          await tx.leadSegment.delete({ where: { id: seg.id } });
          await log.deleted("LeadSegment", seg);
        }
        for (const c of cautionPeriods) {
          const { involved, ...row } = c;
          await tx.caution.delete({ where: { id: c.id } });
          await log.deleted("Caution", { ...row, involved: involved.map((d) => d.personId) } as { id: string });
        }
        const raceAfter = await tx.race.update({ where: { id: raceId }, data: { ...RESET_RACE, status: race.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED" } });
        await log.updated("Race", raceBefore, raceAfter);
        const changed = entries.filter((e) => e.entryOutcome !== "WITHDRAWN");
        if (changed.length) {
          await tx.raceEntry.updateMany({ where: { id: { in: changed.map((e) => e.id) } }, data: RESET_ENTRY });
          const afters = new Map((await tx.raceEntry.findMany({ where: { id: { in: changed.map((e) => e.id) } } })).map((e) => [e.id, e]));
          await log.updatedMany("RaceEntry", changed.map((e) => ({ before: e, after: afters.get(e.id)! })));
        }
        out.races++;
        out.entries += changed.length;
      }

      // Articles written from these results: unpublished, kept.
      const revisions = await tx.contentRevision.findMany({
        where: {
          status: "PUBLISHED",
          OR: [
            ...runIds.map((id) => ({ aiContext: { path: ["runId"], equals: id } })),
            ...[...simulated].map((id) => ({ aiContext: { path: ["raceId"], equals: id } })),
            { aiContext: { path: ["seasonId"], equals: seasonId } },
          ],
        },
      });
      for (const rev of revisions) {
        const doc = await tx.contentDocument.findUnique({ where: { id: rev.documentId } });
        if (doc?.publishedRevisionId === rev.id) {
          const docAfter = await tx.contentDocument.update({ where: { id: doc.id }, data: { publishedRevisionId: null } });
          await log.updated("ContentDocument", doc, docAfter);
          out.articles++;
        }
        const revAfter = await tx.contentRevision.update({ where: { id: rev.id }, data: { status: "SUPERSEDED" } });
        await log.updated("ContentRevision", rev, revAfter);
      }

      // Storylines the runs proposed: withdrawn while nobody has acted on them.
      const storylines = await tx.storyline.findMany({ where: { sourceRunId: { in: runIds } }, include: { links: true, beats: true } });
      for (const st of storylines) {
        if (st.decision !== "PROPOSED") {
          out.approvedKept.storylines++;
          continue;
        }
        const { links, beats, ...row } = st;
        for (const l of links) await log.deleted("StorylineLink", l);
        for (const b of beats) await log.deleted("StorylineBeat", b);
        await tx.storyline.delete({ where: { id: st.id } });
        await log.deleted("Storyline", row);
        out.storylines++;
      }

      // The runs' own consequence proposals.
      const proposals = await tx.consequenceProposal.findMany({ where: { runId: { in: runIds } } });
      for (const p of proposals) {
        if (p.status === "APPROVED") {
          out.approvedKept.proposals++;
          continue;
        }
        if (p.status === "REJECTED") continue;
        const after = await tx.consequenceProposal.update({
          where: { id: p.id },
          data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: `Declined automatically: the ${season.year} simulation it came from was cleared (${reason}).`.slice(0, 2000) },
        });
        await log.updated("ConsequenceProposal", p, after);
        out.proposalsDeclined++;
      }

      for (const r of mine) {
        const before = await tx.simulationRun.findUniqueOrThrow({ where: { id: r.id }, select: { id: true, status: true, archivedAt: true, reviewNote: true } });
        const after = await tx.simulationRun.update({
          where: { id: r.id },
          data: { status: "ARCHIVED", archivedAt: new Date(), reviewNote: [before.reviewNote, `${CLEARED_NOTE} ${reason}`].filter(Boolean).join("\n").slice(0, 2000) },
          select: { id: true, status: true, archivedAt: true, reviewNote: true },
        });
        await log.updated("SimulationRun", before, after);
      }

      const seasonRow = await tx.season.findUniqueOrThrow({ where: { id: seasonId } });
      if (seasonRow.status === "COMPLETE") {
        const after = await tx.season.update({ where: { id: seasonId }, data: { status: "PLANNED" } });
        await log.updated("Season", seasonRow, after);
      }
      return out;
    },
    { reason, rebuildStats: true },
  );
}

type Snap = Record<string, unknown>;

/** Undo the deaths the runs recorded, from the before-images their approval logged. */
async function undoDeaths(tx: Tx, log: ChangeLog, runIds: string[], fatal: Map<string, string>): Promise<string[]> {
  if (!fatal.size) return [];
  const approvals = await tx.changeRecord.findMany({ where: { entityType: "SimulationRun", entityId: { in: runIds }, operation: "UPDATE" }, select: { changeSetId: true } });
  const records = await tx.changeRecord.findMany({
    where: { changeSetId: { in: [...new Set(approvals.map((a) => a.changeSetId))] }, entityType: { in: ["Person", "RaceEntry", "DriverRelationship", "RippleQuestion"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const undone: string[] = [];
  for (const r of records) {
    const before = r.before as Snap | null;
    const after = r.after as Snap | null;
    if (r.entityType === "Person" && r.operation === "UPDATE" && fatal.has(r.entityId) && before && after?.deathDate) {
      const cur = await tx.person.findUnique({ where: { id: r.entityId } });
      if (!cur) continue;
      const restored = await tx.person.update({
        where: { id: r.entityId },
        data: { deathDate: before.deathDate ? new Date(String(before.deathDate)) : null, deathDatePrecision: (before.deathDatePrecision as never) ?? cur.deathDatePrecision, deathPlace: (before.deathPlace as string | null) ?? null },
      });
      await log.updated("Person", cur, restored);
      undone.push(fatal.get(r.entityId)!);
    } else if (r.entityType === "RaceEntry" && r.operation === "UPDATE" && before && after && after.entryOutcome === "WITHDRAWN" && before.entryOutcome !== "WITHDRAWN" && fatal.has(String(after.driverId)) && String(after.notes ?? "").includes("Withdrawn: the driver died")) {
      const cur = await tx.raceEntry.findUnique({ where: { id: r.entityId } });
      if (!cur || cur.entryOutcome !== "WITHDRAWN" || cur.driverId !== after.driverId) continue;
      const restored = await tx.raceEntry.update({ where: { id: r.entityId }, data: { entryOutcome: before.entryOutcome as never, notes: (before.notes as string | null) ?? null } });
      await log.updated("RaceEntry", cur, restored);
    } else if (r.entityType === "DriverRelationship" && r.operation === "UPDATE" && before && after) {
      const cur = await tx.driverRelationship.findUnique({ where: { id: r.entityId } });
      if (!cur || cur.endYear !== after.endYear) continue;
      const restored = await tx.driverRelationship.update({ where: { id: r.entityId }, data: { endYear: (before.endYear as number | null) ?? null } });
      await log.updated("DriverRelationship", cur, restored);
    } else if (r.entityType === "RippleQuestion" && r.operation === "CREATE") {
      const q = await tx.rippleQuestion.findUnique({ where: { id: r.entityId } });
      if (!q) continue;
      if (q.resultProposalId) {
        const p = await tx.consequenceProposal.findUnique({ where: { id: q.resultProposalId } });
        if (p?.status === "APPROVED") throw new DomainError(`A death in this simulation led to an approved change ("${p.title}"). Undo that change first; nothing was cleared.`);
        if (p && p.status !== "REJECTED") {
          const pAfter = await tx.consequenceProposal.update({ where: { id: p.id }, data: { status: "REJECTED", decidedAt: new Date(), decisionNote: "Declined automatically: the death it answered was cleared with its simulation." } });
          await log.updated("ConsequenceProposal", p, pAfter);
        }
      }
      await tx.rippleQuestion.delete({ where: { id: q.id } });
      await log.deleted("RippleQuestion", q);
    }
  }
  return [...new Set(undone)];
}
