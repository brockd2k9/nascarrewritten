import "server-only";
import { hostname } from "node:os";
import { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { universeOf } from "@/editorial/analyze";
import { flagStaleContent } from "@/editorial/stale";
import type { RunConfig } from "@/simulation/config";
import { loadRun } from "@/simulation/load";
import { newSeed } from "@/simulation/rng";
import { checksum, runSimulation, SimulationCancelled, type SimulationReport, type SimulationSnapshot } from "@/simulation/run";
import { MODEL_VERSION } from "@/simulation/types";
import { audited, type Actor, type ChangeLog } from "./audit";
import { applyRunInTx, whyNotApplicable } from "./sim-apply";
import { removeStaleBeats } from "./stale-beats";
import { publishRunNews, publishRunNewsSafely } from "./sim-news";
import { formRunStorylinesSafely } from "./sim-storylines";
import { openRipples } from "./ripples";

/**
 * Simulation runs and their background jobs.
 *
 * Lifecycle: DRAFT (queued) → RUNNING → COMPLETED | FAILED; an administrator
 * then submits a completed run for review (AWAITING_REVIEW) and approves or
 * rejects it; any finished run can be archived. Nothing is ever deleted, and
 * no status — not even APPROVED — writes to the archive: an approved
 * simulation is a reviewed candidate, nothing more.
 *
 * Results are written only when a run completes, in one transaction with
 * its status: a failed or cancelled run leaves no partial results.
 */

const slim = (r: { id: string; type: string; status: string; title: string; seed: string; modelVersion: string; seasonYear: number; inputChecksum: string; reviewNote?: string | null }) => ({
  id: r.id,
  type: r.type,
  status: r.status,
  title: r.title,
  seed: r.seed,
  modelVersion: r.modelVersion,
  seasonYear: r.seasonYear,
  inputChecksum: r.inputChecksum,
  reviewNote: r.reviewNote ?? null,
});

const ACTIVE: ("DRAFT" | "RUNNING")[] = ["DRAFT", "RUNNING"];

/** Queue a new simulation. A repeated submission (same form key) returns the run already created. */
export async function createRun(actor: Actor, config: RunConfig): Promise<{ id: string; duplicate: boolean }> {
  if (config.submissionKey) {
    const existing = await db.simulationRun.findUnique({ where: { submissionKey: config.submissionKey }, select: { id: true } });
    if (existing) return { id: existing.id, duplicate: true };
  }
  const u = await universeOf(db);
  const seed = config.seed ?? newSeed();
  const loaded = await loadRun(db, config, seed, u);
  return queue(actor, { ...loaded, config, seed, snapshot: loaded.snapshot, submissionKey: config.submissionKey, reproducedFromId: null });
}

async function queue(
  actor: Actor,
  a: { snapshot: SimulationSnapshot; title: string; raceId: string | null; seasonId: string | null; config: unknown; seed: string; submissionKey: string | null; reproducedFromId: string | null },
): Promise<{ id: string; duplicate: boolean }> {
  const inputChecksum = checksum(a.snapshot);
  const same = await db.simulationRun.findFirst({ where: { inputChecksum, seed: a.seed, status: { in: ACTIVE } }, select: { id: true } });
  if (same) throw new DomainError("An identical simulation (same inputs and seed) is already queued or running.");
  try {
    return await audited(actor, `Queued simulation: ${a.title}`, async (tx, log) => {
      const run = await tx.simulationRun.create({
        data: {
          type: a.snapshot.type,
          title: a.title,
          seasonYear: a.snapshot.year,
          raceId: a.raceId,
          seasonId: a.seasonId,
          seed: a.seed,
          modelVersion: a.snapshot.modelVersion,
          config: a.config as Prisma.InputJsonValue,
          inputSnapshot: a.snapshot as unknown as Prisma.InputJsonValue,
          inputChecksum,
          submissionKey: a.submissionKey,
          reproducedFromId: a.reproducedFromId,
          createdById: actor.id,
          job: { create: { total: a.snapshot.races.length } },
        },
      });
      await log.created("SimulationRun", slim(run));
      return { id: run.id, duplicate: false };
    });
  } catch (e) {
    // Two identical submissions racing each other: the unique key lets only one through.
    if (a.submissionKey && e instanceof DomainError && /already in use/.test(e.message)) {
      const existing = await db.simulationRun.findUnique({ where: { submissionKey: a.submissionKey }, select: { id: true } });
      if (existing) return { id: existing.id, duplicate: true };
    }
    throw e;
  }
}

/** Re-run exactly: the stored snapshot, seed and model version. The result is compared with the original. */
export async function reproduceRun(actor: Actor, id: string) {
  const run = await db.simulationRun.findUniqueOrThrow({ where: { id } });
  if (run.modelVersion !== MODEL_VERSION) throw new DomainError(`This run used model ${run.modelVersion}; the installed model is ${MODEL_VERSION}, so it cannot be reproduced exactly.`);
  if (!run.resultChecksum) throw new DomainError("Only a completed run can be reproduced.");
  return queue(actor, {
    snapshot: run.inputSnapshot as unknown as SimulationSnapshot,
    title: `Reproduction of: ${run.title}`.slice(0, 300),
    raceId: run.raceId,
    seasonId: run.seasonId,
    config: run.config,
    seed: run.seed,
    submissionKey: null,
    reproducedFromId: run.id,
  });
}

/** Same configuration and seed, with today's ratings, eras and relationships. */
export async function rerunWithCurrentData(actor: Actor, id: string) {
  const run = await db.simulationRun.findUniqueOrThrow({ where: { id } });
  const config = { ...(run.config as RunConfig), seed: run.seed, submissionKey: null } as RunConfig;
  const u = await universeOf(db);
  const loaded = await loadRun(db, config, run.seed, u);
  return queue(actor, { ...loaded, config, seed: run.seed, submissionKey: null, reproducedFromId: null });
}

// ───────────── Background processing ─────────────

export const WORKER_ID = `${hostname()}:${process.pid}`;
/** A RUNNING job whose heartbeat is older than this is considered abandoned. */
export const STALE_AFTER_MS = 10 * 60 * 1000;

/** Claim the oldest queued job (safe with several workers). */
export async function claimNextJob(workerId = WORKER_ID): Promise<string | null> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "SimulationJob" SET status = 'RUNNING', attempt = attempt + 1, "workerId" = ${workerId},
      "startedAt" = now(), "heartbeatAt" = now(), "updatedAt" = now(), progress = 0, error = NULL, message = 'Starting'
    WHERE id = (SELECT id FROM "SimulationJob" WHERE status = 'QUEUED' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1)
    RETURNING id`;
  return rows[0]?.id ?? null;
}

/** Execute one claimed job to completion, failure or cancellation. */
export async function executeJob(jobId: string, options: { failAfterRace?: number } = {}): Promise<"SUCCEEDED" | "FAILED" | "CANCELLED"> {
  const job = await db.simulationJob.findUniqueOrThrow({ where: { id: jobId }, include: { run: true } });
  if (job.status !== "RUNNING") throw new Error(`Job ${jobId} is ${job.status}, not RUNNING.`);
  const run = job.run;
  await db.simulationRun.update({ where: { id: run.id }, data: { status: "RUNNING", startedAt: new Date(), errorMessage: null } });
  let report: SimulationReport;
  try {
    report = await runSimulation(run.inputSnapshot as unknown as SimulationSnapshot, {
      onRace: async (done, total) => {
        if (options.failAfterRace != null && done >= options.failAfterRace) throw new Error("Injected failure (test)");
        const j = await db.simulationJob.update({ where: { id: jobId }, data: { progress: done, total, heartbeatAt: new Date(), message: `Race ${done} of ${total}` }, select: { cancelRequested: true } });
        if (j.cancelRequested) throw new SimulationCancelled();
      },
    });
  } catch (e) {
    const cancelled = e instanceof SimulationCancelled;
    const message = e instanceof Error ? e.message : String(e);
    await db.$transaction([
      db.simulationJob.update({ where: { id: jobId }, data: { status: cancelled ? "CANCELLED" : "FAILED", finishedAt: new Date(), error: message.slice(0, 2000), message: cancelled ? "Cancelled" : "Failed" } }),
      db.simulationRun.update({ where: { id: run.id }, data: { status: "FAILED", errorMessage: message.slice(0, 2000) } }),
    ]);
    return cancelled ? "CANCELLED" : "FAILED";
  }

  const resultChecksum = checksum(report.races.map((r) => ({ results: r.results, events: r.events, lapLeaders: r.lapLeaders })));
  let reproduction: { originalRunId: string; matches: boolean } | null = null;
  if (run.reproducedFromId) {
    const orig = await db.simulationRun.findUnique({ where: { id: run.reproducedFromId }, select: { resultChecksum: true } });
    reproduction = { originalRunId: run.reproducedFromId, matches: orig?.resultChecksum === resultChecksum };
  }
  const people = new Set(Object.keys((run.inputSnapshot as unknown as SimulationSnapshot).people));
  await db.$transaction(
    async (tx) => {
      await tx.simulationResult.createMany({
        data: report.races.flatMap((r) =>
          r.results.map((c) => ({
            runId: run.id,
            raceKey: r.key,
            raceIndex: r.index,
            personId: c.personId && people.has(c.personId) ? c.personId : null,
            teamId: c.teamId,
            carNumber: c.carNumber,
            manufacturerId: c.manufacturerId,
            qualifyingPosition: c.qualifyingPosition,
            qualifyingSpeedMph: c.qualifyingSpeedMph ?? null,
            startPosition: c.startPosition,
            finishPosition: c.finishPosition,
            lapsCompleted: c.lapsCompleted,
            lapsLed: c.lapsLed,
            outcome: c.outcome,
            status: c.status,
            driverPoints: c.driverPoints,
            ownerPoints: c.ownerPoints,
          })),
        ),
      });
      await tx.simulationEvent.createMany({
        data: report.races.flatMap((r) =>
          r.events.map((e) => ({
            runId: run.id,
            raceKey: r.key,
            raceIndex: r.index,
            seq: e.seq,
            lap: e.lap,
            type: e.type,
            classification: e.classification,
            personIds: e.personIds,
            description: e.description,
            context: e.context as Prisma.InputJsonValue,
            effects: e.effects as Prisma.InputJsonValue,
          })),
        ),
      });
      for (const p of report.proposals) {
        await tx.consequenceProposal.create({
          data: {
            runId: run.id,
            kind: p.kind,
            title: p.title.slice(0, 300),
            whatHappened: p.whatHappened,
            rationale: p.rationale,
            influences: p.influences as Prisma.InputJsonValue,
            immediateEffects: p.immediateEffects,
            futureEffects: p.futureEffects,
            affectedYears: p.affectedYears,
            affectedRecords: p.affectedRecords as Prisma.InputJsonValue,
            editorialNotes: p.editorialNotes,
            payload: p.payload ? (p.payload as Prisma.InputJsonValue) : Prisma.DbNull,
            seasonYear: p.seasonYear,
            personId: p.personId && people.has(p.personId) ? p.personId : null,
            person2Id: p.person2Id && people.has(p.person2Id) ? p.person2Id : null,
            sourceEventId: p.sourceEventSeq ? `${p.sourceEventSeq.raceKey}#${p.sourceEventSeq.seq}` : null,
          },
        });
      }
      await tx.simulationRun.update({
        where: { id: run.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          report: report as unknown as Prisma.InputJsonValue,
          resultChecksum,
          validation: { ...report.validation, reproduction } as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.simulationJob.update({ where: { id: jobId }, data: { status: "SUCCEEDED", finishedAt: new Date(), progress: report.races.length, message: "Completed" } });
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
  return "SUCCEEDED";
}

/** Process queued jobs until the queue is empty (or `max` jobs). */
export async function drainQueue(max = 25, workerId = WORKER_ID) {
  await recoverStaleJobs();
  let n = 0;
  while (n < max) {
    const id = await claimNextJob(workerId);
    if (!id) break;
    n++;
    try {
      await executeJob(id);
    } catch (e) {
      console.error(`Simulation job ${id} crashed`, e);
      await markCrashed(id, e);
    }
  }
  return n;
}

async function markCrashed(jobId: string, e: unknown) {
  const msg = (e instanceof Error ? e.message : String(e)).slice(0, 2000);
  const job = await db.simulationJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "RUNNING") return;
  await db.$transaction([
    db.simulationJob.update({ where: { id: jobId }, data: { status: "FAILED", error: msg, finishedAt: new Date(), message: "Failed" } }),
    db.simulationRun.update({ where: { id: job.runId }, data: { status: "FAILED", errorMessage: msg } }),
  ]);
}

/** A worker that stopped (server restart, crash) leaves RUNNING jobs: mark them failed so they can be retried. */
export async function recoverStaleJobs(olderThanMs = STALE_AFTER_MS) {
  const cutoff = new Date(Date.now() - olderThanMs);
  const stale = await db.simulationJob.findMany({ where: { status: "RUNNING", OR: [{ heartbeatAt: { lt: cutoff } }, { heartbeatAt: null }] }, select: { id: true, runId: true } });
  for (const j of stale) {
    await db.$transaction([
      db.simulationJob.updateMany({ where: { id: j.id, status: "RUNNING" }, data: { status: "FAILED", error: "The worker stopped responding. Retry the run.", finishedAt: new Date(), message: "Abandoned" } }),
      db.simulationRun.update({ where: { id: j.runId }, data: { status: "FAILED", errorMessage: "The worker stopped responding. Retry the run." } }),
    ]);
  }
  return stale.length;
}

// ───────────── Administrative actions ─────────────

export async function cancelRun(actor: Actor, id: string) {
  return audited(actor, "Cancelled a simulation", async (tx, log) => {
    const run = await tx.simulationRun.findUniqueOrThrow({ where: { id }, include: { job: true } });
    if (!run.job || !["QUEUED", "RUNNING"].includes(run.job.status)) throw new DomainError("Only a queued or running simulation can be cancelled.");
    if (run.job.status === "QUEUED") {
      const n = await tx.simulationJob.updateMany({ where: { id: run.job.id, status: "QUEUED" }, data: { status: "CANCELLED", finishedAt: new Date(), message: "Cancelled", cancelRequested: true } });
      if (n.count === 1) {
        const after = await tx.simulationRun.update({ where: { id }, data: { status: "FAILED", errorMessage: "Cancelled by an administrator before it started." } });
        await log.updated("SimulationRun", slim(run), slim(after));
        return "cancelled" as const;
      }
    }
    await tx.simulationJob.update({ where: { id: run.job.id }, data: { cancelRequested: true, message: "Cancellation requested" } });
    await log.updated("SimulationJob", { id: run.job.id, cancelRequested: false } as { id: string }, { id: run.job.id, cancelRequested: true } as { id: string });
    return "requested" as const;
  });
}

export async function retryRun(actor: Actor, id: string) {
  return audited(actor, "Retried a simulation", async (tx, log) => {
    const run = await tx.simulationRun.findUniqueOrThrow({ where: { id }, include: { job: true } });
    if (run.status !== "FAILED" || !run.job) throw new DomainError("Only a failed or cancelled simulation can be retried.");
    if (run.modelVersion !== MODEL_VERSION) throw new DomainError(`This run used model ${run.modelVersion}; re-run it with current data instead.`);
    const n = await tx.simulationJob.updateMany({
      where: { id: run.job.id, status: { in: ["FAILED", "CANCELLED"] } },
      data: { status: "QUEUED", cancelRequested: false, error: null, progress: 0, message: "Queued for retry", finishedAt: null },
    });
    if (n.count !== 1) throw new DomainError("This simulation is already queued again.");
    const after = await tx.simulationRun.update({ where: { id }, data: { status: "DRAFT", errorMessage: null } });
    await log.updated("SimulationRun", slim(run), slim(after));
  });
}

async function transition(
  actor: Actor,
  id: string,
  from: string[],
  to: "AWAITING_REVIEW" | "APPROVED" | "REJECTED" | "ARCHIVED",
  summary: string,
  note: string | null,
  extra: Prisma.SimulationRunUncheckedUpdateManyInput = {},
  then?: (tx: Tx, log: ChangeLog) => Promise<boolean>,
  auditOptions: { checkContentLater?: boolean } = {},
) {
  let rebuild = false;
  return audited(
    actor,
    summary,
    async (tx, log) => {
      const before = await tx.simulationRun.findUniqueOrThrow({ where: { id } });
      if (!from.includes(before.status)) throw new DomainError(`This simulation is ${before.status.toLowerCase().replace("_", " ")}; it cannot be ${to === "AWAITING_REVIEW" ? "submitted for review" : to.toLowerCase()} now.`);
      if (to === "AWAITING_REVIEW" && (before.validation as { ok?: boolean } | null)?.ok === false) throw new DomainError("The simulation failed validation; it cannot be submitted for review.");
      // Conditional update: a second click (or a second administrator) finds nothing to change.
      const n = await tx.simulationRun.updateMany({ where: { id, status: before.status }, data: { status: to, ...extra } });
      if (n.count !== 1) throw new DomainError("This simulation was changed by someone else a moment ago. Reload the page.");
      const after = await tx.simulationRun.findUniqueOrThrow({ where: { id } });
      await log.updated("SimulationRun", slim(before), slim(after));
      if (to === "REJECTED") {
        // Proposals of a rejected simulation go with it (kept, never applied).
        const pending = await tx.consequenceProposal.findMany({ where: { runId: id, status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } } });
        for (const p of pending) {
          const upd = await tx.consequenceProposal.update({ where: { id: p.id }, data: { status: "REJECTED", decisionNote: "The simulation that proposed it was rejected.", decidedAt: new Date(), decidedById: actor.id } });
          await log.updated("ConsequenceProposal", { id: p.id, status: p.status } as { id: string }, { id: upd.id, status: upd.status } as { id: string });
        }
      }
      if (then) rebuild = await then(tx, log);
      return after;
    },
    { reason: note, rebuildStats: async () => rebuild, ...auditOptions },
  );
}

export const submitForReview = (actor: Actor, id: string) => transition(actor, id, ["COMPLETED"], "AWAITING_REVIEW", "Simulation submitted for review", null);

/** Work that may finish after the owner's request has been answered (the web server passes Next's `after`); by default it runs at once. */
export type Later = (task: () => Promise<void>) => void | Promise<void>;

export async function decideRun(
  actor: Actor,
  id: string,
  decision: "APPROVED" | "REJECTED",
  note: string | null,
  opts: { confirmDeaths?: boolean; later?: Later } = {},
) {
  if (decision === "REJECTED" && !note) throw new DomainError("Give a reason for rejecting the simulation.");
  // A death is never approved in passing: the owner confirms it explicitly.
  if (decision === "APPROVED" && !opts.confirmDeaths) {
    const rep = (await db.simulationRun.findUniqueOrThrow({ where: { id }, select: { report: true } })).report as unknown as SimulationReport | null;
    const deaths = (rep?.races ?? []).flatMap((r) => r.events.filter((e) => e.type === "FATALITY").map((e) => r.results.find((c) => c.key === e.carKeys[0])?.driverName ?? "a driver"));
    if (deaths.length) throw new DomainError(`This run includes a fatal accident (${deaths.join(", ")}). Tick "I approve the death" to approve it, or reject it and simulate again.`);
  }
  // Approved simulations become canon: approval enters an archive race's
  // simulated results in the archive in the same transaction, so a run is
  // never approved but half-entered. A custom race (or a run with its own
  // participant list) has no archive record to enter; it is approved only.
  const run = await db.simulationRun.findUniqueOrThrow({ where: { id }, select: { config: true, inputSnapshot: true, report: true, validation: true } });
  const enter = decision === "APPROVED" && whyNotApplicable(run) === null;
  // Ripple effects bearing on the season are settled before it becomes canon.
  if (enter) {
    const years = [...new Set(((run.inputSnapshot as unknown as SimulationSnapshot | null)?.races ?? []).map((r) => r.config.year))];
    const open = await openRipples(db, years);
    if (open.length) throw new DomainError(`Settle the ripple effects for ${[...new Set(open.map((q) => q.year))].join(", ")} first (Simulation Center → Ripple Effects): ${open.map((q) => q.title).join("; ")}`);
  }
  let changeSetId: string | null = null;
  const result = await transition(
    actor,
    id,
    ["AWAITING_REVIEW"],
    decision,
    decision === "REJECTED" ? "Simulation rejected" : enter ? "Simulation approved and entered in the archive as canon" : "Simulation approved (custom race: nothing to enter in the archive)",
    note,
    { reviewedById: actor.id, reviewedAt: new Date(), reviewNote: note },
    enter ? async (tx, log) => ((changeSetId = log.changeSetId), await applyRunInTx(tx, log, actor.id, id), true) : undefined,
    // Published writing is checked once the approval is saved, not inside it:
    // the check reads every article about the season's drivers, and it grew
    // with the archive until approving a season took minutes.
    { checkContentLater: true },
  );
  if (enter) await afterEntering(actor, id, changeSetId, opts.later);
  return result;
}

/**
 * What follows a run's entry in the archive, each step in its own ChangeSets
 * (a problem never undoes the approval): published writing that depended on
 * the newsroom writes the results up; the storylines they start are proposed
 * (after the news, so their beats can cite it); and published writing that
 * depended on what changed is flagged for review.
 */
async function afterEntering(actor: Actor, id: string, changeSetId: string | null, later: Later = (task) => task()) {
  const task = async () => {
    await publishRunNewsSafely(actor, id);
    await formRunStorylinesSafely(actor, id);
    // Chapters from earlier runs whose results this one replaced.
    try {
      await removeStaleBeats(actor);
    } catch (e) {
      console.error("Removing storyline chapters of replaced results failed:", e);
    }
    if (changeSetId) {
      try {
        await flagStaleContent(db, { changeSetId, concurrency: 6 });
      } catch (e) {
        console.error("Checking published writing after a simulation was entered failed:", e);
      }
    }
  };
  await later(task);
}

/** Enter an already-approved run in the archive (runs approved before approval entered them). */
export async function applyApprovedRun(actor: Actor, id: string, later?: Later) {
  let changeSetId: string | null = null;
  const n = await audited(actor, "Approved simulation entered in the archive as canon", (tx, log) => ((changeSetId = log.changeSetId), applyRunInTx(tx, log, actor.id, id)), {
    rebuildStats: true,
    checkContentLater: true,
  });
  await afterEntering(actor, id, changeSetId, later);
  return n;
}

/** Write (or rewrite) the articles for an approved run that is in the archive. */
export const writeRunArticles = (actor: Actor, id: string) => publishRunNews(actor, id);
export { formRunStorylines } from "./sim-storylines";

export const archiveRun = (actor: Actor, id: string, note: string | null) =>
  transition(actor, id, ["COMPLETED", "FAILED", "AWAITING_REVIEW", "APPROVED", "REJECTED"], "ARCHIVED", "Simulation archived", note, { archivedAt: new Date() });
