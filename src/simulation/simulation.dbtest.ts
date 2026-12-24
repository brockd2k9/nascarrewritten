import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetDatabase } from "@/test/db-helpers";
import { analyzeBatch, approveBatch, createBatch } from "@/import/service";
import { verifyStats } from "@/stats/db";
import { addRating, createEra, deleteRating, updateRating } from "@/domain/sim-config";
import { addRelationshipEvent, createRelationship, decideRelationship, decideRelationships, setRelationshipStatus, type RelationshipInput } from "@/domain/relationships";
import { createConsequence, decideConsequence, decideConsequences, modifyConsequence } from "@/domain/consequences";
import { applyApprovedRun, archiveRun, cancelRun, claimNextJob, createRun, decideRun, drainQueue, executeJob, recoverStaleJobs, reproduceRun, rerunWithCurrentData, retryRun, submitForReview } from "@/domain/simulation";
import { missingSeconds } from "@/domain/sim-intervals";
import { createResearch } from "@/domain/canon";
import { researchSchema } from "@/lib/validation/canon";
import type { RunConfig } from "./config";
import type { SimulationReport, SimulationSnapshot } from "./run";

/**
 * Simulation Center integration tests on the isolated *_test database, using
 * the fictional 1987 test season. They prove that simulations never touch
 * the archive, that failures leave nothing behind, and that every canon
 * change goes through review and the audit trail.
 */

const SEASON = readFileSync("e2e/fixtures/import/test-season-1987.json", "utf8");
let actor: { id: string };
const ids: Record<string, string> = {};

const raceConfig = (over: Partial<Extract<RunConfig, { type: "RACE" }>> = {}): RunConfig => ({
  type: "RACE",
  raceId: ids.race1!,
  year: null,
  layoutId: null,
  name: null,
  round: null,
  scheduledLaps: null,
  participants: null,
  maxStarters: null,
  pointsSystemId: null,
  seed: "DB-SEED-1",
  conditions: { temperatureF: null, precipitation: null, trackCondition: null, visibility: null, wind: null },
  referenceSpeedMph: null,
  submissionKey: null,
  ...over,
});
const seasonConfig = (over: Partial<Extract<RunConfig, { type: "SEASON" }>> = {}): RunConfig => ({
  type: "SEASON",
  seasonId: ids.season!,
  participants: null,
  maxStarters: null,
  pointsSystemId: null,
  seed: "DB-SEASON",
  raceLimit: null,
  submissionKey: null,
  ...over,
});

/** Everything the archive and its statistics hold, to prove nothing changed. */
async function archiveFingerprint() {
  const [entries, races, standings, stats, lines, seasons, plans, people] = await Promise.all([
    db.raceEntry.findMany({ orderBy: { id: "asc" } }),
    db.race.findMany({ orderBy: { id: "asc" } }),
    db.standingsRow.findMany({ orderBy: { id: "asc" }, select: { driverId: true, position: true, points: true, round: true, championship: true } }),
    db.entryStat.findMany({ orderBy: { entryId: "asc" }, select: { entryId: true, driverPoints: true, isWin: true } }),
    db.statLine.count(),
    db.season.findMany({ orderBy: { id: "asc" } }),
    db.seasonPlan.findMany({ orderBy: { id: "asc" } }),
    db.person.findMany({ orderBy: { id: "asc" } }),
  ]);
  return JSON.stringify({ entries, races, standings, stats, lines, seasons, plans, people });
}

async function runToCompletion(config: RunConfig) {
  const { id } = await createRun(actor, config);
  await drainQueue();
  return db.simulationRun.findUniqueOrThrow({ where: { id }, include: { job: true, results: true, events: true, consequences: true } });
}

const rel = (over: Partial<RelationshipInput> = {}): RelationshipInput => ({
  driverAId: ids.alton!,
  driverBId: ids.dewey!,
  type: "RIVALRY",
  customType: null,
  mutual: true,
  intensity: 70,
  respect: 40,
  tension: 60,
  startYear: 1985,
  endYear: null,
  basis: "RESEARCHED",
  notes: null,
  storylineId: null,
  ...over,
});

beforeAll(async () => {
  actor = await resetDatabase();
  const b = await createBatch(actor, { type: "season", files: [{ filename: "s.json", content: SEASON, type: "season" }] });
  await analyzeBatch(actor, b.id);
  await approveBatch(actor, b.id, { reason: null, confirm: true });
  const person = (first: string) => db.person.findFirstOrThrow({ where: { firstName: first } });
  ids.alton = (await person("Alton")).id;
  ids.dewey = (await person("Dewey")).id;
  ids.lyle = (await person("Lyle")).id;
  ids.season = (await db.season.findFirstOrThrow({ where: { year: 1987 } })).id;
  ids.race1 = (await db.race.findFirstOrThrow({ where: { name: "Brisco 200" } })).id;
  ids.team = (await db.team.findFirstOrThrow({ where: { name: "Brisco Brothers Racing" } })).id;
  ids.layout = (await db.trackLayout.findFirstOrThrow()).id;
});

describe("simulation isolation", () => {
  it("runs a race simulation without modifying official results, standings or statistics", async () => {
    const before = await archiveFingerprint();
    const changeSetsBefore = await db.changeSet.count();
    const run = await runToCompletion(raceConfig());
    expect(run.status).toBe("COMPLETED");
    expect(run.job?.status).toBe("SUCCEEDED");
    expect(run.results).toHaveLength(6);
    expect(run.results.every((r) => r.raceKey === "R1")).toBe(true);
    expect(await archiveFingerprint()).toBe(before);
    expect((await verifyStats(db)).ok).toBe(true);
    // Only the queueing itself was audited; the archive's change history gained nothing else.
    expect(await db.changeSet.count()).toBe(changeSetsBefore + 1);
    // The simulation used the entry list, not the real results.
    const report = run.report as unknown as SimulationReport;
    expect(report.races[0]!.results.map((r) => r.driverName).sort()).toEqual(["Alton Brisco", "Cass Tolliver", "Dewey Hargrove", "Emmett Sorrell", "Lyle Penwright", "Rory Vantreese"]);
    expect(report.pointsSystem).toBe("1987 Test Points");
  });

  it("gives lead-lap gaps in seconds without a recorded speed, and works them out for older runs", async () => {
    const run = await runToCompletion(raceConfig({ seed: "SECONDS-1" }));
    const report = structuredClone(run.report) as unknown as SimulationReport;
    const snapshot = structuredClone(run.inputSnapshot) as unknown as SimulationSnapshot;
    const lead = report.races[0]!.results.filter((c) => c.behindLaps === 0);
    expect(lead.every((c) => c.behindSeconds != null)).toBe(true);
    // As stored before lap times were estimated.
    for (const r of snapshot.races) { delete r.config.estimatedLap; r.config.referenceSpeed = null; }
    for (const c of lead.slice(1)) c.behindSeconds = null;
    const seconds = await missingSeconds(snapshot, report);
    expect(Object.keys(seconds)).toHaveLength(lead.length - 1);
    expect(snapshot.races[0]!.config.estimatedLap).toBeUndefined();
    // A replay that finishes differently is never used.
    expect(await missingSeconds({ ...snapshot, seed: "OTHER" }, report)).toEqual({});
  });

  it("stores simulated qualifying speeds from a given or recorded reference speed", async () => {
    const given = await runToCompletion(raceConfig({ seed: "QSPEED-1", referenceSpeedMph: 70 }));
    expect(given.results.every((r) => typeof r.qualifyingSpeedMph === "number")).toBe(true);
    const givenReport = given.report as unknown as SimulationReport;
    expect(givenReport.races[0]!.assumptions.some((a) => /70\.000 mph \(given by the administrator\)/.test(a))).toBe(true);

    // Blank: the fastest qualifying speed recorded for the race (published results only).
    const race = await db.race.findUniqueOrThrow({ where: { id: ids.race1! }, select: { resultsState: true, entries: { select: { id: true } } } });
    expect(race.resultsState).toBe("PUBLISHED");
    const speeds = [61, 62, 63, 64, 65, 66];
    await Promise.all(race.entries.map((e, i) => db.raceEntry.update({ where: { id: e.id }, data: { qualifyingSpeedMph: speeds[i] ?? null } })));
    try {
      const recorded = await runToCompletion(raceConfig({ seed: "QSPEED-2" }));
      const report = recorded.report as unknown as SimulationReport;
      expect(report.races[0]!.assumptions.some((a) => /66\.000 mph \(the fastest qualifying speed recorded for this race\)/.test(a))).toBe(true);
      expect(recorded.results.every((r) => typeof r.qualifyingSpeedMph === "number")).toBe(true);
    } finally {
      await db.raceEntry.updateMany({ where: { raceId: ids.race1! }, data: { qualifyingSpeedMph: null } });
    }

    // None recorded and none given: no speeds.
    const none = await runToCompletion(raceConfig({ seed: "QSPEED-3" }));
    expect(none.results.every((r) => r.qualifyingSpeedMph === null)).toBe(true);
  });

  it("keeps separate runs separate: two runs cannot overwrite one another", async () => {
    const a = await runToCompletion(raceConfig({ seed: "ISO-A" }));
    const b = await runToCompletion(raceConfig({ seed: "ISO-B" }));
    expect(a.id).not.toBe(b.id);
    const aAgain = await db.simulationResult.findMany({ where: { runId: a.id }, orderBy: { finishPosition: "asc" } });
    expect(aAgain.map((r) => r.id).sort()).toEqual(a.results.map((r) => r.id).sort());
    expect(await db.simulationResult.count({ where: { runId: b.id } })).toBe(6);
  });

  it("leaves no partial records when a simulation fails", async () => {
    const before = await archiveFingerprint();
    const { id } = await createRun(actor, seasonConfig({ seed: "FAIL-1" }));
    const jobId = await claimNextJob();
    expect(await executeJob(jobId!, { failAfterRace: 2 })).toBe("FAILED");
    const run = await db.simulationRun.findUniqueOrThrow({ where: { id }, include: { job: true } });
    expect(run.status).toBe("FAILED");
    expect(run.errorMessage).toMatch(/Injected failure/);
    expect(run.job?.status).toBe("FAILED");
    expect(await db.simulationResult.count({ where: { runId: id } })).toBe(0);
    expect(await db.simulationEvent.count({ where: { runId: id } })).toBe(0);
    expect(await db.consequenceProposal.count({ where: { runId: id } })).toBe(0);
    expect(await archiveFingerprint()).toBe(before);
    // …and can be retried.
    await retryRun(actor, id);
    await drainQueue();
    const retried = await db.simulationRun.findUniqueOrThrow({ where: { id }, include: { job: true } });
    expect(retried.status).toBe("COMPLETED");
    expect(retried.job?.attempt).toBe(2);
    expect(await db.simulationResult.count({ where: { runId: id } })).toBe(18);
  });

  it("does not let rejected simulations affect statistics, and never deletes them", async () => {
    const before = await archiveFingerprint();
    const run = await runToCompletion(raceConfig({ seed: "REJECT-1" }));
    await submitForReview(actor, run.id);
    await expect(decideRun(actor, run.id, "REJECTED", null)).rejects.toThrow(/reason/);
    await decideRun(actor, run.id, "REJECTED", "Not credible");
    expect(await archiveFingerprint()).toBe(before);
    await archiveRun(actor, run.id, "Kept for the record");
    const kept = await db.simulationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(kept.status).toBe("ARCHIVED");
    expect(await db.simulationResult.count({ where: { runId: run.id } })).toBe(6);
    expect((await verifyStats(db)).ok).toBe(true);
  });
});

describe("reproducibility", () => {
  it("reproduces a run exactly from its seed and model version", async () => {
    const run = await runToCompletion(seasonConfig({ seed: "REPRO-DB" }));
    const { id } = await reproduceRun(actor, run.id);
    await drainQueue();
    const copy = await db.simulationRun.findUniqueOrThrow({ where: { id } });
    expect(copy.reproducedFromId).toBe(run.id);
    expect(copy.resultChecksum).toBe(run.resultChecksum);
    expect((copy.validation as { reproduction: { matches: boolean } }).reproduction.matches).toBe(true);
  });

  it("re-running with current data uses today's ratings (same seed, new snapshot)", async () => {
    const run = await runToCompletion(raceConfig({ seed: "CURRENT" }));
    await addRating(actor, "DRIVER", ids.lyle!, { attribute: "rawSpeed", value: 99, seasonFrom: 1980, seasonTo: null, basis: "ESTIMATED", explanation: "Test: a much faster Lyle", researchId: null });
    const { id } = await rerunWithCurrentData(actor, run.id);
    await drainQueue();
    const fresh = await db.simulationRun.findUniqueOrThrow({ where: { id } });
    expect(fresh.seed).toBe(run.seed);
    expect(fresh.inputChecksum).not.toBe(run.inputChecksum);
    const snap = fresh.inputSnapshot as { races: { cars: { personId: string; driver: Record<string, { value: number }> }[] }[] };
    expect(snap.races[0]!.cars.find((c) => c.personId === ids.lyle)!.driver.rawSpeed!.value).toBe(99);
  });
});

describe("jobs", () => {
  it("prevents duplicate submissions", async () => {
    const a = await createRun(actor, raceConfig({ seed: "DUP", submissionKey: "form-key-1" }));
    const b = await createRun(actor, raceConfig({ seed: "DUP", submissionKey: "form-key-1" }));
    expect(b).toEqual({ id: a.id, duplicate: true });
    await expect(createRun(actor, raceConfig({ seed: "DUP", submissionKey: "form-key-2" }))).rejects.toThrow(/already queued or running/);
    await drainQueue();
  });

  it("can be cancelled before it starts and then retried", async () => {
    const { id } = await createRun(actor, raceConfig({ seed: "CANCEL" }));
    expect(await cancelRun(actor, id)).toBe("cancelled");
    expect(await drainQueue()).toBe(0);
    const run = await db.simulationRun.findUniqueOrThrow({ where: { id }, include: { job: true } });
    expect(run.status).toBe("FAILED");
    expect(run.job?.status).toBe("CANCELLED");
    await retryRun(actor, id);
    await expect(retryRun(actor, id)).rejects.toThrow();
    await drainQueue();
    expect((await db.simulationRun.findUniqueOrThrow({ where: { id } })).status).toBe("COMPLETED");
  });

  it("stops a running job at the next race when cancellation is requested", async () => {
    const { id } = await createRun(actor, seasonConfig({ seed: "CANCEL-RUNNING" }));
    const jobId = (await claimNextJob())!;
    expect(await cancelRun(actor, id)).toBe("requested");
    expect(await executeJob(jobId)).toBe("CANCELLED");
    expect(await db.simulationResult.count({ where: { runId: id } })).toBe(0);
  });

  it("tracks progress and recovers jobs abandoned by a stopped worker", async () => {
    const { id } = await createRun(actor, seasonConfig({ seed: "STALE" }));
    const jobId = (await claimNextJob())!;
    await db.simulationJob.update({ where: { id: jobId }, data: { heartbeatAt: new Date(Date.now() - 60 * 60 * 1000) } });
    expect(await recoverStaleJobs()).toBe(1);
    expect((await db.simulationRun.findUniqueOrThrow({ where: { id } })).status).toBe("FAILED");
    await retryRun(actor, id);
    await drainQueue();
    const done = await db.simulationJob.findUniqueOrThrow({ where: { runId: id } });
    expect(done.status).toBe("SUCCEEDED");
    expect(done.progress).toBe(3);
    expect(done.total).toBe(3);
  });

  it("refuses seasons after the universe date and incomplete configurations", async () => {
    await expect(createRun(actor, raceConfig({ raceId: null, year: 1993, layoutId: ids.layout!, scheduledLaps: 100, participants: "x" }))).rejects.toThrow(/universe stands at 1992/);
    await expect(createRun(actor, raceConfig({ raceId: null, year: 1987, layoutId: ids.layout!, scheduledLaps: 100, participants: "no-such-driver" }))).rejects.toThrow(/no driver with slug/);
  });
});

describe("review and approval", () => {
  it("never treats a completed run as approved, and prevents double approval", async () => {
    const run = await runToCompletion(raceConfig({ seed: "APPROVE-1" }));
    await expect(decideRun(actor, run.id, "APPROVED", null)).rejects.toThrow(/cannot be approved now/);
    await submitForReview(actor, run.id);
    await decideRun(actor, run.id, "APPROVED", "Plausible");
    await expect(decideRun(actor, run.id, "APPROVED", "again")).rejects.toThrow();
    const cs = await db.changeSet.findFirstOrThrow({ where: { summary: { startsWith: "Simulation approved" } }, include: { records: true } });
    expect(cs.records.map((r) => r.entityType)).toContain("SimulationRun");
  });
});

describe("approval enters the archive as canon", () => {
  it("replaces the race's results with the simulated ones, publishes them and rebuilds the statistics in one ChangeSet", async () => {
    const run = await runToCompletion(raceConfig({ seed: "CANON-1" }));
    const report = run.report as unknown as SimulationReport;
    const sim = report.races[0]!;
    await submitForReview(actor, run.id);
    await decideRun(actor, run.id, "APPROVED", "Canon");

    const race = await db.race.findUniqueOrThrow({ where: { id: ids.race1! }, include: { entries: true, leadSegments: true, cautionPeriods: true } });
    expect(race.resultsState).toBe("PUBLISHED");
    expect(race.status).toBe("COMPLETED");
    expect(race.canonStatus).toBe("INVENTED"); // the fictional fixture stays invented; real races become ALTERED
    expect(race.actualLaps).toBe(sim.actualLaps);
    expect(race.cautions).toBe(sim.cautions);
    expect(race.leadChanges).toBe(sim.leadChanges);
    expect(race.lapLeadersComplete).toBe(true);
    expect(race.leadSegments).toHaveLength(sim.lapLeaders.length);
    expect(race.cautionPeriods).toHaveLength(sim.events.filter((e) => e.type === "CAUTION").length);
    expect(race.poleEntryId).toBe(sim.poleKey!.slice(1));
    for (const r of sim.results) {
      const e = race.entries.find((x) => x.id === r.key.slice(1))!;
      expect(e.finishPosition).toBe(r.finishPosition);
      expect(e.startPosition).toBe(r.startPosition);
      expect(e.lapsCompleted).toBe(r.lapsCompleted);
      expect(e.lapsLed).toBe(r.lapsLed);
      expect(e.entryOutcome).toBe(r.outcome);
      expect(e.prizeMoney).toBeNull();
      // The interval behind the winner: seconds for a lead-lap car, else nothing stored (laps down come from the laps).
      if (r.finishPosition !== 1 && r.behindLaps === 0 && r.behindSeconds != null) expect(Number(e.intervalSeconds)).toBeCloseTo(Math.max(0.001, r.behindSeconds), 3);
      else expect(e.intervalSeconds).toBeNull();
    }
    // The statistics count the simulated winner.
    const winner = sim.results.find((r) => r.finishPosition === 1)!;
    expect((await db.entryStat.findUniqueOrThrow({ where: { entryId: winner.key.slice(1) } })).isWin).toBe(true);
    expect((await verifyStats(db)).ok).toBe(true);

    const applied = await db.simulationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(applied.status).toBe("APPROVED");
    expect(applied.appliedAt).not.toBeNull();
    expect(applied.appliedById).toBe(actor.id);
    const cs = await db.changeSet.findFirstOrThrow({ where: { summary: "Simulation approved and entered in the archive as canon" }, orderBy: { createdAt: "desc" }, include: { records: true } });
    const types = new Set(cs.records.map((r) => r.entityType));
    for (const t of ["SimulationRun", "Race", "RaceEntry", "LeadSegment"]) expect(types.has(t), t).toBe(true);
    // The replaced values stay in the history.
    expect(cs.records.some((r) => r.entityType === "RaceEntry" && r.operation === "UPDATE" && r.before !== null)).toBe(true);

    // Never twice.
    await expect(applyApprovedRun(actor, run.id)).rejects.toThrow(/already in the archive/);
  });

  it("gives a season without a points system the one the approved simulation was scored with", async () => {
    const system = await db.pointsSystem.findFirstOrThrow();
    const enter = async (seed: string, pointsSystemId: string | null) => {
      const run = await runToCompletion(raceConfig({ seed, pointsSystemId }));
      await db.simulationRun.update({ where: { id: run.id }, data: { status: "APPROVED" } });
      await applyApprovedRun(actor, run.id);
      return db.season.findUniqueOrThrow({ where: { id: run.seasonId! } });
    };
    const original = await enter("POINTS-0", null);
    await db.season.update({ where: { id: original.id }, data: { driverPointsSystemId: null, ownerPointsSystemId: null } });
    // Not scored: nothing to adopt.
    expect((await enter("POINTS-1", null)).driverPointsSystemId).toBeNull();
    const after = await enter("POINTS-2", system.id);
    expect(after.driverPointsSystemId).toBe(system.id);
    expect(after.ownerPointsSystemId).toBe(system.id);
    expect(await db.standingsRow.count({ where: { seasonId: after.id, points: { gt: 0 } } })).toBeGreaterThan(0);
    // A system the season already has is kept.
    const other = await db.pointsSystem.create({ data: { slug: "other-points", name: "Other Points", kind: system.kind, rules: system.rules as object } });
    expect((await enter("POINTS-3", other.id)).driverPointsSystemId).toBe(system.id);
    await db.pointsSystem.delete({ where: { id: other.id } });
    expect((await verifyStats(db)).ok).toBe(true);
    await db.season.update({ where: { id: original.id }, data: { driverPointsSystemId: original.driverPointsSystemId, ownerPointsSystemId: original.ownerPointsSystemId } });
  });

  it("enters a run that was approved before approval entered results, once", async () => {
    const run = await runToCompletion(raceConfig({ seed: "CANON-2" }));
    await db.simulationRun.update({ where: { id: run.id }, data: { status: "APPROVED" } });
    const before = await archiveFingerprint();
    await applyApprovedRun(actor, run.id);
    expect(await archiveFingerprint()).not.toBe(before);
    const sim = (run.report as unknown as SimulationReport).races[0]!;
    const winner = sim.results.find((r) => r.finishPosition === 1)!;
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: winner.key.slice(1) } })).finishPosition).toBe(1);
    await expect(applyApprovedRun(actor, run.id)).rejects.toThrow(/already in the archive/);
    expect((await verifyStats(db)).ok).toBe(true);
  });

  it("refuses runs that are not approved", async () => {
    const run = await runToCompletion(raceConfig({ seed: "CANON-3" }));
    await expect(applyApprovedRun(actor, run.id)).rejects.toThrow(/Only an approved simulation/);
  });

  it("approves a run with its own participant list without entering anything", async () => {
    const slugs = (await db.person.findMany({ where: { id: { in: [ids.alton!, ids.dewey!, ids.lyle!] } } })).map((p) => p.slug).join("\n");
    // A deterministic seed whose tiny field runs to the finish (validation passes).
    let run = await runToCompletion(raceConfig({ seed: "CANON-4-0", participants: slugs }));
    for (let i = 1; i < 20 && (run.validation as { ok?: boolean } | null)?.ok === false; i++) run = await runToCompletion(raceConfig({ seed: `CANON-4-${i}`, participants: slugs }));
    await submitForReview(actor, run.id);
    const before = await archiveFingerprint();
    await decideRun(actor, run.id, "APPROVED", "Custom field");
    expect(await archiveFingerprint()).toBe(before);
    const after = await db.simulationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("APPROVED");
    expect(after.appliedAt).toBeNull();
    await expect(applyApprovedRun(actor, run.id)).rejects.toThrow(/own participant list/);
  });

  it("refuses to approve into a locked season and changes nothing", async () => {
    const run = await runToCompletion(raceConfig({ seed: "CANON-5" }));
    await submitForReview(actor, run.id);
    await db.season.update({ where: { id: ids.season! }, data: { isLocked: true, lockReason: "Test lock" } });
    const before = await archiveFingerprint();
    await expect(decideRun(actor, run.id, "APPROVED", "Canon")).rejects.toThrow(/locked/);
    expect(await archiveFingerprint()).toBe(before);
    const after = await db.simulationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("AWAITING_REVIEW");
    expect(after.appliedAt).toBeNull();
    await db.season.update({ where: { id: ids.season! }, data: { isLocked: false, lockReason: null } });
  });
});

describe("ratings", () => {
  it("validates ranges, provenance, overlaps and the universe date", async () => {
    const base = { attribute: "consistency", value: 70, seasonFrom: 1985, seasonTo: null, basis: "ESTIMATED" as const, explanation: "Test", researchId: null };
    const r = await addRating(actor, "DRIVER", ids.alton!, base);
    await expect(addRating(actor, "DRIVER", ids.alton!, { ...base, seasonFrom: 1987 })).rejects.toThrow(/already has a value/);
    await expect(addRating(actor, "DRIVER", ids.alton!, { ...base, attribute: "warp" })).rejects.toThrow(/not a driver attribute/);
    await expect(addRating(actor, "DRIVER", ids.alton!, { ...base, attribute: "patience", value: 0 })).rejects.toThrow();
    await expect(addRating(actor, "DRIVER", ids.alton!, { ...base, attribute: "patience", seasonFrom: 1995 })).rejects.toThrow(/universe stands at 1992/);
    await expect(addRating(actor, "DRIVER", ids.alton!, { ...base, attribute: "patience", basis: "DOCUMENTED", explanation: null })).rejects.toThrow();
    await updateRating(actor, r.id, { ...base, seasonTo: 1986 }, null);
    await addRating(actor, "DRIVER", ids.alton!, { ...base, seasonFrom: 1987, value: 80 });
    await addRating(actor, "TEAM", ids.team!, { attribute: "equipment", value: 75, seasonFrom: 1980, seasonTo: null, basis: "ESTIMATED", explanation: "Test", researchId: null });
    const run = await runToCompletion(raceConfig({ seed: "RATED" }));
    const snap = run.inputSnapshot as { races: { cars: { personId: string; driver: Record<string, { value: number }>; team: Record<string, { value: number }> }[] }[] };
    const alton = snap.races[0]!.cars.find((c) => c.personId === ids.alton)!;
    expect(alton.driver.consistency!.value).toBe(80);
    expect(alton.team.equipment!.value).toBe(75);
    const tmp = await addRating(actor, "TRACK_LAYOUT", ids.layout!, { attribute: "roughness", value: 60, seasonFrom: 1960, seasonTo: null, basis: "ESTIMATED", explanation: "Test", researchId: null });
    await deleteRating(actor, tmp.id);
    const audit = await db.changeRecord.count({ where: { entityType: "SimRating" } });
    expect(audit).toBeGreaterThanOrEqual(6);
  });

  it("validates eras", async () => {
    await createEra(actor, { name: "Test era", startYear: 1980, endYear: 1989, settings: { qualifyingFormat: { value: "TIME_TRIAL", basis: "DOCUMENTED", note: null } }, notes: null });
    await expect(createEra(actor, { name: "Overlap", startYear: 1989, endYear: 1991, settings: {}, notes: null })).rejects.toThrow(/Overlaps/);
    await expect(createEra(actor, { name: "Future", startYear: 1990, endYear: 1999, settings: {}, notes: null })).rejects.toThrow(/universe stands/);
    await expect(createEra(actor, { name: "Bad", startYear: 1950, endYear: 1955, settings: { fieldSpread: { value: 500, basis: "DOCUMENTED" } }, notes: null })).rejects.toThrow();
  });
});

describe("relationships", () => {
  it("requires research or an explicit alternate-history approval, and authorization through the audited layer", async () => {
    const r = await createRelationship(actor, rel());
    expect(r.status).toBe("PROPOSED");
    await expect(decideRelationship(actor, r.id, "APPROVED", "Looks right")).rejects.toThrow(/needs supporting research/);
    await createResearch(actor, researchSchema.parse({ kind: "SOURCE", title: "Test source", confidence: "SINGLE_SOURCE", supports: "They raced hard in 1985–87", driverRelationshipId: r.id }));
    const ok = await decideRelationship(actor, r.id, "APPROVED", null);
    expect(ok.status).toBe("ACTIVE");
    await expect(decideRelationship(actor, r.id, "APPROVED", null)).rejects.toThrow(/already been approved/);
    const alt = await createRelationship(actor, rel({ driverBId: ids.lyle!, type: "FRIENDS", basis: "ALTERNATE_HISTORY" }));
    await expect(decideRelationship(actor, alt.id, "APPROVED", null)).rejects.toThrow(/approval note/);
    await decideRelationship(actor, alt.id, "APPROVED", "Deliberate divergence for testing");
    await expect(setRelationshipStatus(actor, alt.id, "DORMANT", null)).rejects.toThrow(/reason/);
    await setRelationshipStatus(actor, alt.id, "DORMANT", "They drifted apart");
    expect(await db.changeRecord.count({ where: { entityType: "DriverRelationship" } })).toBeGreaterThanOrEqual(5);
    await expect(createRelationship(actor, rel({ driverBId: ids.alton! }))).rejects.toThrow();
    await expect(createRelationship(actor, rel({ startYear: 1999 }))).rejects.toThrow(/universe stands/);
    ids.rivalry = r.id;
  });

  it("approves several at once, each through its own checks", async () => {
    const a = await createRelationship(actor, rel({ driverAId: ids.lyle!, driverBId: ids.dewey!, type: "COMPETITIVE_TENSION", basis: "ALTERNATE_HISTORY" }));
    const b = await createRelationship(actor, rel({ driverAId: ids.lyle!, driverBId: ids.dewey!, type: "PROFESSIONAL_RESPECT", basis: "ALTERNATE_HISTORY" }));
    const c = await createRelationship(actor, rel({ driverAId: ids.lyle!, driverBId: ids.dewey!, type: "MENTORSHIP" })); // researched, no source
    // Alternate-history approval without a note: nothing changes.
    await expect(decideRelationships(actor, [a.id, b.id, c.id], "APPROVED", null)).rejects.toThrow(/approval note/);
    expect(await db.driverRelationship.count({ where: { id: { in: [a.id, b.id, c.id] }, decision: "PROPOSED" } })).toBe(3);
    const { done, failed } = await decideRelationships(actor, [a.id, b.id, c.id], "APPROVED", "Bulk approval for testing");
    expect(done).toEqual([a.id, b.id]);
    expect(failed.map((f) => f.id)).toEqual([c.id]);
    expect(failed[0]!.message).toMatch(/needs supporting research/);
    for (const id of [a.id, b.id]) expect((await db.driverRelationship.findUniqueOrThrow({ where: { id } })).status).toBe("ACTIVE");
    await expect(decideRelationships(actor, [c.id], "REJECTED", null)).rejects.toThrow(/reason/);
    expect((await decideRelationships(actor, [c.id], "REJECTED", "Not supported")).done).toEqual([c.id]);
    // Leave the register as the following tests expect it.
    await db.driverRelationship.deleteMany({ where: { id: { in: [a.id, b.id, c.id] } } });
  });

  it("feeds only approved, active relationships into the snapshot", async () => {
    const run = await runToCompletion(raceConfig({ seed: "REL-SNAP" }));
    const snap = run.inputSnapshot as { relationships: { id: string; type: string }[] };
    expect(snap.relationships.map((x) => x.id)).toEqual([ids.rivalry, ids.rivalry]); // mutual: both directions
    expect(snap.relationships.some((x) => x.type === "FRIENDS")).toBe(false); // dormant
  });

  it("adds events with tension changes inside the relationship's span only", async () => {
    await addRelationshipEvent(actor, ids.rivalry!, { year: 1986, title: "Close battle", description: "Documented in a test source", tensionDelta: 5, respectDelta: 5, basis: "RESEARCHED", raceId: null });
    await expect(addRelationshipEvent(actor, ids.rivalry!, { year: 1980, title: "Too early", description: "x", tensionDelta: 0, respectDelta: 0, basis: "RESEARCHED", raceId: null })).rejects.toThrow(/outside/);
  });
});

describe("consequences", () => {
  it("require an approved simulation, apply through one audited ChangeSet, and cannot be approved twice", async () => {
    // Force contact by running until a proposal appears (deterministic seeds).
    let proposal = null as Awaited<ReturnType<typeof db.consequenceProposal.findFirst>>;
    let runId = "";
    for (let i = 0; i < 40 && !proposal; i++) {
      const run = await runToCompletion(seasonConfig({ seed: `CONSEQ-${i}` }));
      proposal = await db.consequenceProposal.findFirst({ where: { runId: run.id, kind: { in: ["RELATIONSHIP_CHANGE", "NEW_RELATIONSHIP"] } } });
      runId = run.id;
    }
    expect(proposal, "some seed produces a relationship proposal").not.toBeNull();
    await expect(decideConsequence(actor, proposal!.id, "APPROVE", null)).rejects.toThrow(/has not been approved/);
    await submitForReview(actor, runId);
    await decideRun(actor, runId, "APPROVED", "OK");
    const relBefore = await db.driverRelationship.count();
    const evBefore = await db.driverRelationshipEvent.count();
    const after = await decideConsequence(actor, proposal!.id, "APPROVE", "Accepted as alternate history");
    expect(after.status).toBe("APPROVED");
    expect(after.appliedChangeSetId).toBeTruthy();
    const cs = await db.changeSet.findUniqueOrThrow({ where: { id: after.appliedChangeSetId! }, include: { records: true } });
    expect(cs.records.map((r) => r.entityType)).toContain("ConsequenceProposal");
    if (proposal!.kind === "NEW_RELATIONSHIP") {
      expect(await db.driverRelationship.count()).toBe(relBefore + 1);
      const created = await db.driverRelationship.findFirstOrThrow({ orderBy: { createdAt: "desc" } });
      expect(created.basis).toBe("ALTERNATE_HISTORY");
    } else {
      expect(await db.driverRelationshipEvent.count()).toBe(evBefore + 1);
    }
    await expect(decideConsequence(actor, proposal!.id, "APPROVE", null)).rejects.toThrow(/already been approved/);
  });

  it("flags conflicts with locked seasons instead of changing them", async () => {
    await db.season.update({ where: { id: ids.season! }, data: { isLocked: true, lockReason: "Test lock" } });
    const c = await createConsequence(actor, {
      kind: "DRIVER_RETIREMENT",
      title: "Test retirement",
      whatHappened: "A driver retires after 1987",
      rationale: "Manual test",
      immediateEffects: null,
      futureEffects: null,
      editorialNotes: null,
      affectedYears: [1987],
      payload: null,
      personId: ids.lyle!,
      person2Id: null,
    });
    const before = await archiveFingerprint();
    await expect(decideConsequence(actor, c.id, "APPROVE", null)).rejects.toThrow(/locked/);
    expect(await archiveFingerprint()).toBe(before);
    expect((await db.consequenceProposal.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("PROPOSED");
    await db.season.update({ where: { id: ids.season! }, data: { isLocked: false, lockReason: null } });
  });

  it("turns an archive-level development into a proposed decision, not a change", async () => {
    const c = await createConsequence(actor, {
      kind: "DRIVER_TEAM_CHANGE",
      title: "Test team change",
      whatHappened: "Lyle Penwright joins Brisco Brothers for 1988",
      rationale: "Manual test",
      immediateEffects: "None until adopted",
      futureEffects: null,
      editorialNotes: null,
      affectedYears: [1988],
      payload: null,
      personId: ids.lyle!,
      person2Id: null,
    });
    await expect(decideConsequence(actor, c.id, "REQUEST_RESEARCH", null)).rejects.toThrow(/research is needed/);
    await decideConsequence(actor, c.id, "REQUEST_RESEARCH", "Check 1988 entry lists");
    await modifyConsequence(actor, c.id, { title: "Test team change (revised)", whatHappened: "Lyle Penwright joins Brisco Brothers for 1988", rationale: "Manual test", immediateEffects: null, futureEffects: null, editorialNotes: null, affectedYears: [1988], payload: null }, "revised");
    const before = await archiveFingerprint();
    const after = await decideConsequence(actor, c.id, "APPROVE", "Proceed to canon review");
    expect(after.divergenceNoteId).toBeTruthy();
    const note = await db.divergenceNote.findUniqueOrThrow({ where: { id: after.divergenceNoteId! }, include: { links: true } });
    expect(note.decision).toBe("PROPOSED");
    expect(note.links[0]!.personId).toBe(ids.lyle);
    expect(await archiveFingerprint()).toBe(before);
  });

  it("decides several proposals at once, each on its own, reporting the ones that cannot be", async () => {
    const make = (title: string) =>
      createConsequence(actor, {
        kind: "DRIVER_TEAM_CHANGE", title, whatHappened: "Bulk test", rationale: "Manual test", immediateEffects: null, futureEffects: null, editorialNotes: null,
        affectedYears: [1988], payload: null, personId: ids.lyle!, person2Id: null,
      });
    const [a, b, c] = [await make("Bulk A"), await make("Bulk B"), await make("Bulk C")];
    await decideConsequence(actor, b.id, "REJECT", "Decided earlier");
    await expect(decideConsequences(actor, [a.id], "REJECT", null)).rejects.toThrow(/reason/);
    const { done, failed } = await decideConsequences(actor, [a.id, b.id, c.id], "APPROVE", "Bulk approval");
    expect(done).toEqual([a.id, c.id]);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.title).toBe("Bulk B");
    expect(failed[0]!.message).toMatch(/already been rejected/);
    for (const id of [a.id, c.id]) {
      const p = await db.consequenceProposal.findUniqueOrThrow({ where: { id } });
      expect(p.status).toBe("APPROVED");
      expect(p.decisionNote).toBe("Bulk approval");
      expect(p.appliedChangeSetId).toBeTruthy();
    }
    // One ChangeSet per proposal, as when deciding them one by one.
    const sets = await db.consequenceProposal.findMany({ where: { id: { in: [a.id, c.id] } }, select: { appliedChangeSetId: true } });
    expect(new Set(sets.map((x) => x.appliedChangeSetId)).size).toBe(2);
  });

  it("rejecting a simulation rejects its pending proposals", async () => {
    let runId = "";
    for (let i = 0; i < 40; i++) {
      const run = await runToCompletion(seasonConfig({ seed: `REJ-${i}` }));
      if (run.consequences.length) {
        runId = run.id;
        break;
      }
    }
    expect(runId).not.toBe("");
    await submitForReview(actor, runId);
    await decideRun(actor, runId, "REJECTED", "Not used");
    const pending = await db.consequenceProposal.count({ where: { runId, status: "PROPOSED" } });
    expect(pending).toBe(0);
  });
});

describe("approval writes the news", () => {
  it("publishes a recap and a report for every race, and the season recap and champion's story, all passing the fact check", async () => {
    // An approved rivalry on record, so the newsroom can write about it when the two meet.
    const rv = await createRelationship(actor, rel({ basis: "ALTERNATE_HISTORY", startYear: 1985 }));
    await decideRelationship(actor, rv.id, "APPROVED", "Approved for the news test");
    await db.driverRelationship.update({ where: { id: rv.id }, data: { status: "ACTIVE" } });

    const run = await runToCompletion(seasonConfig({ seed: "NEWS-1" }));
    await submitForReview(actor, run.id);
    await decideRun(actor, run.id, "APPROVED", "Canon");
    const after = await db.simulationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.articlesNote).toBeNull();
    expect(after.articlesAt).not.toBeNull();
    expect(after.articlesNote).toBeNull();
    expect((await db.season.findUniqueOrThrow({ where: { id: ids.season! } })).status).toBe("COMPLETE");

    const revs = await db.contentRevision.findMany({ where: { aiContext: { path: ["runId"], equals: run.id } }, include: { document: true } });
    const races = await db.race.findMany({ where: { seasonId: ids.season! } });
    for (const race of races) {
      const recap = revs.find((r) => r.document.kind === "RACE_RECAP" && r.document.raceId === race.id);
      expect(recap?.status, `${race.name} recap`).toBe("PUBLISHED");
      expect(recap!.document.publishedRevisionId).toBe(recap!.id);
      const report = revs.find((r) => r.document.kind === "ARTICLE" && r.document.category === "RACE_REPORT" && (r.aiContext as { raceId?: string }).raceId === race.id);
      expect(report?.status, `${race.name} report`).toBe("PUBLISHED");
      expect(report!.document.inUniverseDate?.toISOString().slice(0, 10)).toBe(race.date?.toISOString().slice(0, 10));
    }
    expect(revs.find((r) => r.document.kind === "SEASON_SUMMARY")?.status).toBe("PUBLISHED");
    expect(revs.some((r) => r.document.title.includes("Wins the 1987 Championship") && r.status === "PUBLISHED")).toBe(true);
    for (const r of revs) expect((r.checks as { errors: number }).errors, r.document.title).toBe(0);
    for (const r of revs) expect(r.body).not.toMatch(/\b(he|his|him|she|her)\b/i);

    // The rivalry, when the two met on track, is written about as an approved rivalry on record.
    const rivalry = revs.filter((r) => r.document.tags.includes("rivalry"));
    for (const r of rivalry) expect(r.body).toMatch(/whose (rivalry|feud) has been on the record since \d{4}/);

    // Writing again revises the same documents: nothing is duplicated, one published text each.
    const docs = await db.contentDocument.count();
    const { writeRunArticles } = await import("@/domain/simulation");
    await writeRunArticles(actor, run.id);
    expect(await db.contentDocument.count()).toBe(docs);
    for (const id of new Set(revs.map((r) => r.documentId))) expect(await db.contentRevision.count({ where: { documentId: id, status: "PUBLISHED" } })).toBe(1);
    expect((await verifyStats(db)).ok).toBe(true);
  });

  it("unpublishes generated articles a later simulation of the race no longer supports", async () => {
    // A first-win story written for one result goes when a new result has another winner.
    const stories = await db.contentRevision.findMany({ where: { status: "PUBLISHED", aiContext: { path: ["articleKey"], string_starts_with: "firstwin:" } }, select: { documentId: true, aiContext: true } });
    let seed = 0;
    let run = null as Awaited<ReturnType<typeof runToCompletion>> | null;
    const before = new Map(stories.map((s) => [(s.aiContext as { articleKey: string }).articleKey, s.documentId]));
    for (; seed < 10; seed++) {
      run = await runToCompletion(seasonConfig({ seed: `NEWS-AGAIN-${seed}` }));
      const winners = (run.report as unknown as SimulationReport).races.map((r) => r.results.find((c) => c.finishPosition === 1)?.personId);
      if ([...before.keys()].some((k) => !winners.includes(k.split(":")[2]))) break;
    }
    await submitForReview(actor, run!.id);
    await decideRun(actor, run!.id, "APPROVED", "Canon again");
    expect((await db.simulationRun.findUniqueOrThrow({ where: { id: run!.id } })).articlesNote).toBeNull();
    const report = run!.report as unknown as SimulationReport;
    for (const [key, docId] of before) {
      const raceKey = key.split(":")[1];
      const race = report.races.find((r) => (run!.inputSnapshot as unknown as { races: { config: { key: string; archiveRaceId: string } }[] }).races.find((x) => x.config.key === r.key)?.config.archiveRaceId === raceKey);
      const stillFirst = race?.results.find((c) => c.finishPosition === 1)?.personId === key.split(":")[2];
      const doc = await db.contentDocument.findUniqueOrThrow({ where: { id: docId } });
      if (!stillFirst) expect(doc.publishedRevisionId, key).toBeNull();
    }
  });
});

describe("a fatal accident in an approved run", () => {
  it("records the death, leaves the driver's later entries as did not start, and reports it", async () => {
    // A fatal accident is rare; write one into a stored result, as the engine would,
    // for a driver who crashed out of the first race and led none of the later ones.
    const pickVictim = (rep: SimulationReport) =>
      rep.races[0]!.results.find((c) => c.outcome === "DNF" && c.personId && rep.races.slice(1).every((r) => { const x = r.results.find((y) => y.personId === c.personId); return x && x.lapsLed === 0 && x.finishPosition !== 1 && r.poleKey !== x.key; }));
    let run = null as Awaited<ReturnType<typeof runToCompletion>> | null;
    for (let i = 0; i < 20 && !(run && pickVictim(run.report as unknown as SimulationReport)); i++) run = await runToCompletion(seasonConfig({ seed: `FATAL-${i}` }));
    const report = structuredClone(run!.report) as unknown as SimulationReport;
    const [first, ...later] = report.races;
    const victim = pickVictim(report)!;
    expect(victim).toBeDefined();
    Object.assign(victim, { status: "Fatal accident", statusCategory: "ACCIDENT", fatal: true });
    first!.events.push({ seq: 9999, lap: victim.retiredLap ?? 1, type: "FATALITY", classification: "SAFETY", carKeys: [victim.key], personIds: [victim.personId!], description: `${victim.driverName} was fatally injured.`, context: {}, effects: { fatal: victim.key }, confidence: "SIMULATED" });
    for (const r of later) {
      const gone = r.results.find((c) => c.personId === victim.personId)!;
      r.results = r.results.filter((c) => c !== gone).map((c) => (c.finishPosition != null && gone.finishPosition != null && c.finishPosition > gone.finishPosition ? { ...c, finishPosition: c.finishPosition - 1 } : c));
      r.absent = [{ key: gone.key, personId: gone.personId, driverName: gone.driverName, reason: "Died (test)." }];
    }
    await db.simulationRun.update({ where: { id: run!.id }, data: { report: report as never } });
    // A later season still to be run, with the driver on its entry list.
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race88 = await db.race.create({ data: { seasonId: season88.id, sequence: 99, slug: "fatal-test-88", name: "Fatal Test 300", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-03-01"), scheduledLaps: 300, round: 1 } });
    const laterEntry = await db.raceEntry.create({ data: { raceId: race88.id, driverId: victim.personId!, carNumber: "77", sortOrder: 0 } });
    const rv = await db.driverRelationship.create({ data: { driverAId: victim.personId!, driverBId: victim.personId === ids.alton ? ids.dewey! : ids.alton!, type: "RIVALRY", startYear: 1985, status: "ACTIVE", decision: "APPROVED" } });
    // Ripple effects: the driver owns a team and has a child (approved family link) entered in 1989.
    const kid = await db.person.create({ data: { slug: "ripple-kid", firstName: "Rookie", lastName: "Ripplekid", roles: ["DRIVER"] } });
    await db.personLink.create({ data: { personAId: victim.personId!, personBId: kid.id, type: "PARENT_OF", status: "APPROVED", source: "Test" } });
    const rippleTeam = await db.team.create({ data: { slug: "ripple-racing", name: "Ripple Racing" } });
    ids.rippleTeam = rippleTeam.id;
    const owned = await db.teamOwnership.create({ data: { teamId: rippleTeam.id, personId: victim.personId!, startDate: new Date("1980-01-01") } });
    ids.victim = victim.personId!;
    ids.kid = kid.id;
    ids.ownership = owned.id;
    await submitForReview(actor, run!.id);
    // A death is approved only explicitly.
    await expect(decideRun(actor, run!.id, "APPROVED", "Canon")).rejects.toThrow(/I approve the death/);
    await decideRun(actor, run!.id, "APPROVED", "Canon", { confirmDeaths: true });

    const person = await db.person.findUniqueOrThrow({ where: { id: victim.personId! } });
    const races = await db.race.findMany({ where: { seasonId: ids.season! }, orderBy: { sequence: "asc" }, include: { track: true } });
    expect(person.deathDate?.toISOString().slice(0, 10)).toBe(races[0]!.date?.toISOString().slice(0, 10));
    expect(person.deathPlace).toContain(races[0]!.track.name);
    for (const r of races.slice(1)) {
      const e = await db.raceEntry.findFirstOrThrow({ where: { raceId: r.id, driverId: victim.personId! } });
      expect(e.entryOutcome).toBe("DID_NOT_START");
      expect(e.finishPosition).toBeNull();
    }
    // Out of later seasons: the entry still to be run is withdrawn, the relationship ends, and no new entry is accepted.
    const laterAfter = await db.raceEntry.findUniqueOrThrow({ where: { id: laterEntry.id } });
    expect(laterAfter.entryOutcome).toBe("WITHDRAWN");
    expect(laterAfter.notes).toMatch(/died on/);
    expect((await db.driverRelationship.findUniqueOrThrow({ where: { id: rv.id } })).endYear).toBe(1987);
    const { assertAliveFor } = await import("@/domain/death");
    await expect(db.$transaction((tx) => assertAliveFor(tx, race88.id, [victim.personId!]))).rejects.toThrow(/cannot be entered/);
    await expect(db.$transaction((tx) => assertAliveFor(tx, races[0]!.id, [victim.personId!]))).resolves.toBeUndefined();
    await db.raceEntry.delete({ where: { id: laterEntry.id } });
    await db.race.delete({ where: { id: race88.id } });
    const e0 = await db.raceEntry.findFirstOrThrow({ where: { raceId: races[0]!.id, driverId: victim.personId! } });
    expect(e0.finishStatusText).toBe("Fatal accident");

    const after = await db.simulationRun.findUniqueOrThrow({ where: { id: run!.id } });
    expect(after.articlesNote).toBeNull();
    const notice = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `death:${races[0]!.id}:${victim.personId}` } }, include: { document: true } });
    expect(notice?.status).toBe("PUBLISHED");
    expect(notice!.document.title).toContain("Dies After Accident");
    expect((await verifyStats(db)).ok).toBe(true);
  });

  it("raises ripple effects for the driver's team and family, decided by the owner", async () => {
    const { decideRipple, openRipples, scanDeathRipples } = await import("@/domain/ripples");
    const qs = await db.rippleQuestion.findMany({ where: { causePersonId: ids.victim! }, orderBy: { year: "asc" } });
    expect(qs.map((q) => [q.year, q.subjectTeamId ? "team" : "person"])).toEqual([[1988, "team"], [1988, "person"]]);
    expect(await scanDeathRipples(actor)).toBe(0);
    expect((await openRipples(db, [1988])).length).toBe(2);
    const teamQ = qs.find((q) => q.subjectTeamId)!;
    const kidQ = qs.find((q) => q.subjectPersonId === ids.kid)!;
    expect(kidQ.title).toMatch(/^Does Rookie Ripplekid still race after .+'s death\?$/);

    // The child takes over the team.
    await expect(decideRipple(actor, teamQ.id, "nope", null)).rejects.toThrow(/Choose one of the options/);
    await decideRipple(actor, teamQ.id, `family:${ids.kid}`, "The family keeps it");
    const resolved = await db.rippleQuestion.findUniqueOrThrow({ where: { id: teamQ.id } });
    expect(resolved).toMatchObject({ status: "RESOLVED", chosenKey: `family:${ids.kid}` });
    expect((await db.consequenceProposal.findUniqueOrThrow({ where: { id: resolved.resultProposalId! } })).status).toBe("APPROVED");
    expect((await db.teamOwnership.findFirstOrThrow({ where: { teamId: ids.rippleTeam!, personId: ids.kid! } })).startDate?.getUTCFullYear()).toBe(1988);
    expect((await db.teamOwnership.findUniqueOrThrow({ where: { id: ids.ownership! } })).endDate?.toISOString().slice(0, 10)).toBe("1987-12-31");
    await expect(decideRipple(actor, teamQ.id, "close", null)).rejects.toThrow(/already decided/);

    // The child's career as in history: nothing changes.
    await decideRipple(actor, kidQ.id, "as-history", null);
    expect((await db.rippleQuestion.findUniqueOrThrow({ where: { id: kidQ.id } })).resultProposalId).toBeNull();
    expect(await openRipples(db, [1988])).toEqual([]);

    await db.teamOwnership.deleteMany({ where: { OR: [{ id: ids.ownership! }, { personId: ids.kid! }] } });
  });
});

describe("storylines and the simulator", () => {
  it("reads an approved storyline, proposes a beat, and the approved beat is documented by the season recap", async () => {
    const { createStoryline, addStorylineLink, decideStoryline } = await import("@/domain/storylines");
    const [lyle, dewey] = await db.person.findMany({ where: { id: { in: [ids.lyle!, ids.dewey!] } }, select: { id: true, slug: true } });
    const st = await createStoryline(actor, { kind: "RIVALRY", title: "Lyle and Dewey", summary: null, notes: null, startYear: 1987, endYear: null } as never);
    await addStorylineLink(actor, st.id, `driver:${lyle!.slug}`, "rival");
    await addStorylineLink(actor, st.id, `driver:${dewey!.slug}`, "rival");

    // A proposed storyline is not read.
    let run = await runToCompletion(seasonConfig({ seed: "STORY-0" }));
    expect((run.inputSnapshot as unknown as SimulationSnapshot).storylines ?? []).toEqual([]);

    await decideStoryline(actor, st.id, { decision: "APPROVED", decisionNote: null });
    run = await runToCompletion(seasonConfig({ seed: "STORY-1" }));
    const snap = run.inputSnapshot as unknown as SimulationSnapshot;
    expect(snap.storylines?.map((s) => s.id)).toContain(st.id);
    expect(snap.storylines!.find((s) => s.id === st.id)!.personIds.sort()).toEqual([lyle!.id, dewey!.id].sort());
    // Either a relationship record covers the pair, or the storyline makes them rivals.
    expect(snap.relationships.some((r) => [r.fromId, r.toId].sort().join() === [lyle!.id, dewey!.id].sort().join())).toBe(true);

    const beat = await db.consequenceProposal.findFirstOrThrow({ where: { runId: run.id, kind: "STORYLINE_BEAT", payload: { path: ["storylineId"], equals: st.id } } });
    expect(beat.title).toBe("Lyle and Dewey: the 1987 season (simulated)");
    await submitForReview(actor, run.id);
    await decideRun(actor, run.id, "APPROVED", "Canon");
    await decideConsequence(actor, beat.id, "APPROVE", null);
    const beats = await db.storylineBeat.findMany({ where: { storylineId: st.id }, include: { document: true } });
    expect(beats).toHaveLength(1);
    expect(beats[0]!.year).toBe(1987);
    expect(beats[0]!.description).toContain("starts");
    expect(beats[0]!.document?.kind).toBe("SEASON_SUMMARY");

    // The approved storyline is in the public news, with its beat; it passes the fact check.
    const articleOf = async () => {
      const rev = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `storyline:${st.id}` } }, orderBy: { createdAt: "desc" }, select: { documentId: true } });
      return rev ? db.contentDocument.findUniqueOrThrow({ where: { id: rev.documentId }, include: { publishedRevision: true, relations: true } }) : null;
    };
    let article = await articleOf();
    expect(article?.kind).toBe("ARTICLE");
    expect(article?.category).toBe("FEATURE");
    expect(article?.title).toBe("Lyle and Dewey");
    expect(article?.publishedRevision?.body).toContain("**1987.** Lyle and Dewey: the 1987 season");
    expect(article!.relations.map((r) => r.personId).filter(Boolean).sort()).toEqual([lyle!.id, dewey!.id].sort());

    // Rejected: the article leaves the site (it stays in the history).
    await decideStoryline(actor, st.id, { decision: "REJECTED", decisionNote: "Not canon after all" });
    article = await articleOf();
    expect(article?.publishedRevisionId).toBeNull();
    // Approved again: back in the news.
    await decideStoryline(actor, st.id, { decision: "APPROVED", decisionNote: null });
    expect((await articleOf())?.publishedRevisionId).toBeTruthy();
  });
});

describe("storylines formed by approved simulations", () => {
  it("forms proposed storylines with their drivers and first beat, once, and never one that was rejected", async () => {
    const run = await runToCompletion(seasonConfig({ seed: "FORM-1" }));
    await submitForReview(actor, run.id);
    await decideRun(actor, run.id, "APPROVED", "Canon");
    const formed = await db.storyline.findMany({ where: { sourceRunId: run.id }, include: { links: true, beats: true } });
    // The season is complete: its champion's thread (first title) or a title fight, at least, unless already formed by an earlier run.
    const anyFormed = await db.storyline.count({ where: { autoKey: { not: null } } });
    expect(anyFormed).toBeGreaterThan(0);
    for (const s of formed) {
      expect(s.decision).toBe("PROPOSED");
      expect(s.autoKey).toBeTruthy();
      expect(s.links.some((l) => l.personId)).toBe(true);
      expect(s.links.some((l) => l.seasonId === ids.season)).toBe(true);
      expect(s.beats).toHaveLength(1);
      expect(s.beats[0]!.year).toBe(1987);
      expect(s.notes).toContain("Formed automatically");
    }
    const run2 = await db.simulationRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(run2.articlesNote ?? "").not.toMatch(/Forming storylines stopped/);

    // Looking again forms nothing new.
    const { formRunStorylines } = await import("@/domain/sim-storylines");
    const before = await db.storyline.count();
    expect(await formRunStorylines(actor, run.id)).toBe(0);

    // A rejected one stays rejected and is not formed again, even by a later run.
    const any = await db.storyline.findFirstOrThrow({ where: { autoKey: { not: null } } });
    const { decideStoryline } = await import("@/domain/storylines");
    if (any.decision !== "REJECTED") await decideStoryline(actor, any.id, { decision: "REJECTED", decisionNote: "Not this thread" });
    const run3 = await runToCompletion(seasonConfig({ seed: "FORM-2" }));
    await submitForReview(actor, run3.id);
    await decideRun(actor, run3.id, "APPROVED", "Canon");
    expect(await db.storyline.count({ where: { autoKey: any.autoKey } })).toBe(1);
    expect((await db.storyline.findUniqueOrThrow({ where: { id: any.id } })).decision).toBe("REJECTED");
    expect(await db.storyline.count()).toBeGreaterThanOrEqual(before);
    // What the first run formed and nobody acted on is replaced by the later result.
    const left = await db.storyline.findMany({ where: { sourceRunId: run.id, decision: "PROPOSED" } });
    expect(left).toEqual([]);
  });
});

describe("safety measures", () => {
  it("are adopted only when approved, make later simulations safer, and are news", async () => {
    const { proposeSafetyMeasure } = await import("@/domain/safety");
    // A fatal accident in an earlier test's simulated season may already have proposed a measure: start clean.
    await db.consequenceProposal.updateMany({ where: { kind: "SAFETY_MEASURE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, data: { status: "REJECTED", decisionNote: "Test: cleared" } });
    await expect(proposeSafetyMeasure(actor, "head-and-neck", 1988, "Test")).rejects.toThrow(/not available before 2000/);
    const p = await proposeSafetyMeasure(actor, "roll-bars", 1988, "After a run of fatal accidents");
    await expect(proposeSafetyMeasure(actor, "roll-bars", 1988, "Again")).rejects.toThrow(/already proposed/);
    // Proposed: not in force.
    let run = await runToCompletion(seasonConfig({ seed: "SAFE-0", raceLimit: 1 }));
    expect((run.inputSnapshot as unknown as SimulationSnapshot).safety).toEqual([]);
    expect((run.inputSnapshot as unknown as SimulationSnapshot).safetyPending).toEqual(["roll-bars"]);

    await decideConsequence(actor, p.id, "APPROVE", null);
    const m = await db.safetyMeasure.findUniqueOrThrow({ where: { key: "roll-bars" } });
    expect(m).toMatchObject({ year: 1988, factor: 0.78, proposalId: p.id });
    const article = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: "rule:roll-bars" } }, include: { document: true } });
    expect(article?.status, JSON.stringify(article?.checks)).toBe("PUBLISHED");
    expect(article!.document.category).toBe("RULE_CHANGE");
    expect(article!.body).toContain("from the start of the 1988 season");
    await expect(proposeSafetyMeasure(actor, "roll-bars", 1989, "Again")).rejects.toThrow(/already been adopted/);

    // In force from 1988: the 1987 season is simulated without it.
    run = await runToCompletion(seasonConfig({ seed: "SAFE-1", raceLimit: 1 }));
    const snap = run.inputSnapshot as unknown as SimulationSnapshot;
    expect(snap.safety?.map((x) => x.key)).toEqual(["roll-bars"]);
    const { safetyFactor } = await import("./safety");
    expect(safetyFactor(snap.safety, 1987)).toBe(1);
    expect(safetyFactor(snap.safety, 1988)).toBe(0.78);
    await db.safetyMeasure.delete({ where: { id: m.id } });
  });
});

describe("retirement", () => {
  it("is proposed, and once approved takes the driver out of every later season and is news", async () => {
    const { proposeOwnMove, applyLineupChange } = await import("@/domain/silly-season");
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race88 = await db.race.create({ data: { seasonId: season88.id, sequence: 98, slug: "retire-test-88", name: "Retire Test 300", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-04-01"), scheduledLaps: 300, round: 1 } });
    const driver = ids.dewey!;
    const entry = await db.raceEntry.create({ data: { raceId: race88.id, driverId: driver, carNumber: "88", sortOrder: 0 } });
    const p = await proposeOwnMove(actor, { season: 1988, move: "RETIRE", driverId: driver, otherDriverId: null, teamId: null, carNumber: null, reason: "Test retirement" });
    expect(p.kind).toBe("DRIVER_RETIREMENT");
    // Nothing happens before approval.
    expect((await db.person.findUniqueOrThrow({ where: { id: driver } })).retiredAfterYear).toBeNull();
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } })).entryOutcome).not.toBe("WITHDRAWN");

    await decideConsequence(actor, p.id, "APPROVE", null);
    expect((await db.person.findUniqueOrThrow({ where: { id: driver } })).retiredAfterYear).toBe(1987);
    const after = await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(after.entryOutcome).toBe("WITHDRAWN");
    expect(after.notes).toMatch(/retired after the 1987 season/);
    const { assertAliveFor } = await import("@/domain/death");
    await expect(db.$transaction((tx) => assertAliveFor(tx, race88.id, [driver]))).rejects.toThrow(/retired after the 1987 season/);
    await expect(db.$transaction((tx, ) => applyLineupChange(tx, { created: async () => {}, updated: async () => {}, deleted: async () => {} } as never, { lineup: "RETIRE", season: 1988, driverId: driver }))).rejects.toThrow(/already retired/);
    const article = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `retire:${driver}` } }, include: { document: true } });
    expect(article?.status).toBe("PUBLISHED");
    expect(article!.document.title).toMatch(/Retires$/);

    await db.person.update({ where: { id: driver }, data: { retiredAfterYear: null } });
    await db.raceEntry.delete({ where: { id: entry.id } });
    await db.race.delete({ where: { id: race88.id } });
  });
});

describe("team sales and closures", () => {
  const later = async (slug: string, teamId: string) => {
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race = await db.race.create({ data: { seasonId: season88.id, sequence: 97, slug, name: `Team Test ${slug}`, trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-05-01"), scheduledLaps: 300, round: 1 } });
    const entry = await db.raceEntry.create({ data: { raceId: race.id, driverId: ids.lyle!, teamId, carNumber: "55", sortOrder: 0 } });
    return { race, entry };
  };

  it("a sale moves the ownership to the buyer from the next season, keeps the entries, and is news", async () => {
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const teamId = ids.team!;
    const seller = await db.teamOwnership.create({ data: { teamId, personId: ids.alton!, role: "PRINCIPAL", startDate: new Date("1980-01-01") } });
    const { race, entry } = await later("sale-88", teamId);
    const p = await proposeOwnMove(actor, { season: 1988, move: "SELL", driverId: ids.dewey!, otherDriverId: null, teamId, carNumber: null, reason: "Test sale" });
    expect(p.kind).toBe("TEAM_SALE");
    expect((await db.teamOwnership.findUniqueOrThrow({ where: { id: seller.id } })).endDate).toBeNull();

    await decideConsequence(actor, p.id, "APPROVE", null);
    expect((await db.teamOwnership.findUniqueOrThrow({ where: { id: seller.id } })).endDate?.toISOString().slice(0, 10)).toBe("1987-12-31");
    const bought = await db.teamOwnership.findFirstOrThrow({ where: { teamId, personId: ids.dewey! } });
    expect(bought.startDate?.toISOString().slice(0, 10)).toBe("1988-01-01");
    expect((await db.person.findUniqueOrThrow({ where: { id: ids.dewey! } })).roles).toContain("OWNER");
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } })).entryOutcome).not.toBe("WITHDRAWN");
    const article = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `sale:${teamId}:1988` } }, include: { document: true } });
    expect(article?.status, JSON.stringify(article?.checks)).toBe("PUBLISHED");
    expect(article!.document.title).toMatch(/Buys Brisco Brothers Racing$/);
    expect(article!.body).toContain("from Alton");

    await db.teamOwnership.deleteMany({ where: { id: { in: [seller.id, bought.id] } } });
    await db.raceEntry.delete({ where: { id: entry.id } });
    await db.race.delete({ where: { id: race.id } });
  });

  it("a closure takes the team out of every later season, refuses new entries, and is news", async () => {
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const teamId = ids.team!;
    const { race, entry } = await later("close-88", teamId);
    const p = await proposeOwnMove(actor, { season: 1988, move: "CLOSE", driverId: null, otherDriverId: null, teamId, carNumber: null, reason: "Test closure" });
    expect(p.kind).toBe("TEAM_CLOSURE");
    expect((await db.team.findUniqueOrThrow({ where: { id: teamId } })).closedAfterYear).toBeNull();

    await decideConsequence(actor, p.id, "APPROVE", null);
    expect((await db.team.findUniqueOrThrow({ where: { id: teamId } })).closedAfterYear).toBe(1987);
    const after = await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(after.entryOutcome).toBe("WITHDRAWN");
    expect(after.notes).toMatch(/team closed after the 1987 season/);
    const { assertTeamOpen } = await import("@/domain/team-changes");
    await expect(db.$transaction((tx) => assertTeamOpen(tx, race.id, teamId))).rejects.toThrow(/closed after the 1987 season/);
    await expect(db.$transaction((tx) => assertTeamOpen(tx, ids.race1!, teamId))).resolves.toBeUndefined();
    const article = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `close:${teamId}:1988` } }, include: { document: true } });
    expect(article?.status, JSON.stringify(article?.checks)).toBe("PUBLISHED");
    expect(article!.document.title).toBe("Brisco Brothers Racing Closes");

    await db.team.update({ where: { id: teamId }, data: { closedAfterYear: null } });
    await db.raceEntry.delete({ where: { id: entry.id } });
    await db.race.delete({ where: { id: race.id } });
  });
});

describe("sponsors", () => {
  it("only approved register sponsors can join; joining and leaving change later entries, make news, and move equipment", async () => {
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const { addStarterSponsors, decideSponsor } = await import("@/domain/sponsors");
    const teamId = ids.team!;
    expect(await addStarterSponsors(actor)).toBeGreaterThan(5);
    expect(await addStarterSponsors(actor)).toBe(0);
    const stp = await db.sponsor.findUniqueOrThrow({ where: { slug: "stp" } });
    expect(stp.status).toBe("PROPOSED");

    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race = await db.race.create({ data: { seasonId: season88.id, sequence: 98, slug: "sponsor-88", name: "Sponsor Test 88", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-05-01"), scheduledLaps: 300, round: 1 } });
    const entry = await db.raceEntry.create({ data: { raceId: race.id, driverId: ids.lyle!, teamId, carNumber: "55", sortOrder: 0 } });

    // Not approved yet: the move is refused on approval.
    const early = await proposeOwnMove(actor, { season: 1988, move: "SPONSOR_JOIN", driverId: null, otherDriverId: null, teamId, carNumber: null, sponsorId: stp.id, reason: "Test" });
    expect(early.kind).toBe("SPONSORSHIP");
    await expect(decideConsequence(actor, early.id, "APPROVE", null)).rejects.toThrow(/not approved in the sponsor register/);

    await decideSponsor(actor, stp.id, "APPROVED");
    await decideConsequence(actor, early.id, "APPROVE", null);
    const deal = await db.teamSponsorship.findFirstOrThrow({ where: { teamId, sponsorId: stp.id } });
    expect(deal).toMatchObject({ startYear: 1988, endYear: null, proposalId: early.id });
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } })).sponsor).toBe("STP");
    const { sponsorEquipmentDelta } = await import("@/simulation/sponsors");
    expect(sponsorEquipmentDelta([{ startYear: 1988, endYear: null, joinedInUniverse: true, endedInUniverse: false }], 1988)).toBeGreaterThan(0);
    const joinNews = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `sponsor:${teamId}:stp:1988:join` } }, include: { document: true } });
    expect(joinNews?.status, JSON.stringify(joinNews?.checks)).toBe("PUBLISHED");
    expect(joinNews!.document.title).toBe("STP To Sponsor Brisco Brothers Racing");

    // It cannot back a second team at the same time.
    const other = await db.team.create({ data: { slug: "sponsor-other", name: "Other Racing" } });
    const twice = await proposeOwnMove(actor, { season: 1988, move: "SPONSOR_JOIN", driverId: null, otherDriverId: null, teamId: other.id, carNumber: null, sponsorId: stp.id, reason: "Test" });
    await expect(decideConsequence(actor, twice.id, "APPROVE", null)).rejects.toThrow(/already backs Brisco Brothers Racing/);

    // Leaving after 1988: the 1989 entry loses the name.
    const season89 = (await db.season.findFirst({ where: { year: 1989, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1989 } }));
    const race89 = await db.race.create({ data: { seasonId: season89.id, sequence: 99, slug: "sponsor-89", name: "Sponsor Test 89", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1989-05-01"), scheduledLaps: 300, round: 1 } });
    const entry89 = await db.raceEntry.create({ data: { raceId: race89.id, driverId: ids.lyle!, teamId, carNumber: "55", sortOrder: 0, sponsor: "STP" } });
    const leave = await proposeOwnMove(actor, { season: 1989, move: "SPONSOR_LEAVE", driverId: null, otherDriverId: null, teamId, carNumber: null, sponsorId: stp.id, reason: "Test" });
    await decideConsequence(actor, leave.id, "APPROVE", null);
    expect(await db.teamSponsorship.findUniqueOrThrow({ where: { id: deal.id } })).toMatchObject({ endYear: 1988, endedByProposalId: leave.id });
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry89.id } })).sponsor).toBeNull();
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } })).sponsor).toBe("STP");
    const leaveNews = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `sponsor:${teamId}:stp:1989:leave` } }, include: { document: true } });
    expect(leaveNews?.status, JSON.stringify(leaveNews?.checks)).toBe("PUBLISHED");

    await db.consequenceProposal.deleteMany({ where: { kind: "SPONSORSHIP" } });
    await db.teamSponsorship.deleteMany({});
    await db.raceEntry.deleteMany({ where: { id: { in: [entry.id, entry89.id] } } });
    await db.race.deleteMany({ where: { id: { in: [race.id, race89.id] } } });
    await db.team.delete({ where: { id: other.id } });
  });
});

describe("sponsors in a simulation", () => {
  it("a sponsor joined in this universe makes the team's equipment better in the snapshot", async () => {
    const { loadRun } = await import("@/simulation/load");
    const universe = { currentDate: new Date("2026-01-01"), currentYear: 2026 };
    const before = await loadRun(db, raceConfig(), "SP", universe);
    const car = (r: typeof before) => r.snapshot.races[0]!.cars.find((c) => c.teamId === ids.team)!;
    const base = car(before).team.equipment?.value ?? 50;
    const sp = await db.sponsor.create({ data: { slug: "snapshot-test", name: "Snapshot Test Co", firstYear: 1950, status: "APPROVED" } });
    const proposal = await db.consequenceProposal.create({ data: { kind: "SPONSORSHIP", title: "t", whatHappened: "t", rationale: "t", seasonYear: 1987, affectedYears: [1987], status: "APPROVED" } });
    await db.teamSponsorship.create({ data: { teamId: ids.team!, sponsorId: sp.id, startYear: 1987, proposalId: proposal.id } });
    const after = await loadRun(db, raceConfig(), "SP", universe);
    expect(car(after).team.equipment).toMatchObject({ value: base + 3, basis: "ALTERNATE_HISTORY" });
    expect((after.snapshot.notes ?? []).join("\n")).toMatch(/Sponsor changes in this universe: Brisco Brothers Racing equipment \+3/);
    await db.teamSponsorship.deleteMany({ where: { sponsorId: sp.id } });
    await db.consequenceProposal.delete({ where: { id: proposal.id } });
    await db.sponsor.delete({ where: { id: sp.id } });
  });
});

describe("factory programs", () => {
  it("a make entering signs a team (its later cars switch), is news, and changes the make's ratings; a withdrawal too", async () => {
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const { loadRun } = await import("@/simulation/load");
    const teamId = ids.team!;
    const make = await db.manufacturer.create({ data: { slug: "factory-test", name: "Factorytest", firstYear: 1980 } });
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race = await db.race.create({ data: { seasonId: season88.id, sequence: 96, slug: "factory-88", name: "Factory Test 88", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-05-01"), scheduledLaps: 300, round: 1 } });
    const entry = await db.raceEntry.create({ data: { raceId: race.id, driverId: ids.lyle!, teamId, carNumber: "55", sortOrder: 0 } });
    const published87 = await db.raceEntry.findFirstOrThrow({ where: { raceId: ids.race1!, teamId } });

    const enter = await proposeOwnMove(actor, { season: 1988, move: "MAKE_ENTER", driverId: null, otherDriverId: null, teamId, carNumber: null, manufacturerId: make.id, reason: "Test" });
    expect(enter.kind).toBe("MANUFACTURER_CHANGE");
    expect(enter.title).toBe("Factorytest enters with Brisco Brothers Racing for 1988");
    await decideConsequence(actor, enter.id, "APPROVE", null);
    expect(await db.manufacturerChange.findFirstOrThrow({ where: { manufacturerId: make.id } })).toMatchObject({ year: 1988, move: "ENTER", teamId, proposalId: enter.id });
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } })).manufacturerId).toBe(make.id);
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: published87.id } })).manufacturerId).toBe(published87.manufacturerId);
    const news = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `factory:${make.id}:1988:enter` } }, include: { document: true } });
    expect(news?.status, JSON.stringify(news?.checks)).toBe("PUBLISHED");
    expect(news!.document.title).toBe("Factorytest Enters With Brisco Brothers Racing");

    // Twice in the same season is refused.
    const again = await proposeOwnMove(actor, { season: 1988, move: "MAKE_ENTER", driverId: null, otherDriverId: null, teamId: null, carNumber: null, manufacturerId: make.id, reason: "Test" });
    await expect(decideConsequence(actor, again.id, "APPROVE", null)).rejects.toThrow(/already approved/);

    // The 1987 race's cars with an entered make are faster in a simulation; here the make backs 1988, so 1987 is unchanged.
    const universe = { currentDate: new Date("2026-01-01"), currentYear: 2026 };
    const before = await loadRun(db, raceConfig(), "FX", universe);
    expect((before.snapshot.notes ?? []).join("\n")).not.toMatch(/Factorytest/);
    const anyMake = published87.manufacturerId!;
    const base = before.snapshot.races[0]!.cars.find((c) => c.manufacturerId === anyMake)!.make;
    const w = await db.manufacturerChange.create({ data: { manufacturerId: anyMake, year: 1987, move: "WITHDRAW" } });
    const after = await loadRun(db, raceConfig(), "FX", universe);
    const m = after.snapshot.races[0]!.cars.find((c) => c.manufacturerId === anyMake)!.make;
    expect(m.strength!.value).toBe((base.strength?.value ?? 50) - 4);
    expect(m.reliability!.value).toBe((base.reliability?.value ?? 50) - 3);
    expect((after.snapshot.notes ?? []).join("\n")).toMatch(/without factory support/);

    await db.manufacturerChange.delete({ where: { id: w.id } });
    await db.consequenceProposal.deleteMany({ where: { kind: "MANUFACTURER_CHANGE" } });
    await db.raceEntry.delete({ where: { id: entry.id } });
    await db.race.delete({ where: { id: race.id } });
    await db.manufacturerChange.deleteMany({ where: { manufacturerId: make.id } });
  });
});

describe("rules and the schedule", () => {
  it("tracks join and leave a season's schedule, rules change points and ratings, all as approved proposals with news", async () => {
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const { loadRun } = await import("@/simulation/load");
    const own = (m: Record<string, unknown>) => proposeOwnMove(actor, { season: 1988, driverId: null, otherDriverId: null, teamId: null, carNumber: null, reason: "Test", ...m } as never);
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const raceA = await db.race.create({ data: { seasonId: season88.id, sequence: 1, slug: "rules-88-a", name: "Rules Test 300", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-05-01"), scheduledLaps: 300, round: 1 } });
    await db.raceEntry.create({ data: { raceId: raceA.id, driverId: ids.lyle!, teamId: ids.team!, carNumber: "55", sortOrder: 0 } });
    const t87 = await db.track.findUniqueOrThrow({ where: { id: race87.trackId } });
    const race87Track = () => t87.name;
    const track = await db.track.create({ data: { slug: "testville-speedway", name: "Testville Speedway", openedYear: 1950, layouts: { create: { name: "Oval", lengthMiles: 0.5, surface: "DIRT" } } } });

    // A track joins: a new race after the first, with its field.
    const join = await own({ move: "TRACK_JOIN", trackId: track.id, raceDate: "1988-06-12", laps: 200, raceName: "Testville 100" });
    expect(join.kind).toBe("TRACK_CHANGE");
    await decideConsequence(actor, join.id, "APPROVE", null);
    const added = await db.race.findFirstOrThrow({ where: { seasonId: season88.id, trackId: track.id }, include: { entries: true } });
    expect(added).toMatchObject({ name: "Testville 100", round: 2, sequence: 2, scheduledLaps: 200, canonStatus: "INVENTED", status: "SCHEDULED" });
    expect(Number(added.scheduledDistanceMiles)).toBe(100);
    expect(added.entries.map((e) => [e.driverId, e.carNumber])).toEqual([[ids.lyle!, "55"]]);
    expect((await db.race.findUniqueOrThrow({ where: { id: raceA.id } })).round).toBe(1);
    const joinNews = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `track:${track.id}:1988:join` } }, include: { document: true } });
    expect(joinNews?.status, JSON.stringify(joinNews?.checks)).toBe("PUBLISHED");
    expect(joinNews!.document.title).toBe("Testville Speedway Joins The Schedule");
    // The offseason after 1987 sees the 1988 schedule.
    const { buildSillyInput } = await import("@/domain/silly-season");
    const input = await buildSillyInput(db, 1987, "S");
    expect(input.schedule?.next.map((t) => t.name).sort()).toEqual([race87Track(), "Testville Speedway"].sort());
    expect(input.schedule?.candidates.map((c) => c.id)).not.toContain(track.id);
    // A season with results cannot change its schedule.
    const early = await proposeOwnMove(actor, { season: 1987, move: "TRACK_LEAVE", trackId: race87.trackId, driverId: null, otherDriverId: null, teamId: null, carNumber: null, reason: "Test" });
    await expect(decideConsequence(actor, early.id, "APPROVE", null)).rejects.toThrow(/has races with results/);

    // ...and leaves again: cancelled, not counted.
    const leave = await own({ move: "TRACK_LEAVE", trackId: track.id });
    await decideConsequence(actor, leave.id, "APPROVE", null);
    expect(await db.race.findUniqueOrThrow({ where: { id: added.id } })).toMatchObject({ status: "CANCELLED", round: null, countsForPoints: false });
    expect((await db.scheduleChange.findMany({ where: { trackId: track.id }, orderBy: { createdAt: "asc" } })).map((c) => c.move)).toEqual(["JOIN", "LEAVE"]);

    // A new points system from 1988: 1988 changes, 1987 (with results) does not.
    const ps = await db.pointsSystem.findFirstOrThrow();
    const before87 = season87.driverPointsSystemId;
    const pts = await own({ move: "RULE_POINTS", pointsSystemId: ps.id });
    await decideConsequence(actor, pts.id, "APPROVE", null);
    expect((await db.season.findUniqueOrThrow({ where: { id: season88.id } })).driverPointsSystemId).toBe(ps.id);
    expect((await db.season.findUniqueOrThrow({ where: { id: season87.id } })).driverPointsSystemId).toBe(before87);

    // An engine limit and parity rules: recorded, news, and (for a season in force) in the simulation.
    const make = (await db.raceEntry.findFirstOrThrow({ where: { raceId: ids.race1!, manufacturerId: { not: null } } })).manufacturerId!;
    const limit = await own({ move: "RULE_MAKE_LIMIT", manufacturerId: make });
    await decideConsequence(actor, limit.id, "APPROVE", null);
    const limitNews = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `rule:limit:${make}:1988` } } });
    expect(limitNews?.status, JSON.stringify(limitNews?.checks)).toBe("PUBLISHED");
    const parity = await own({ move: "RULE_PARITY" });
    await decideConsequence(actor, parity.id, "APPROVE", null);
    const universe = { currentDate: new Date("2026-01-01"), currentYear: 2026 };
    const base = await loadRun(db, raceConfig(), "RL", universe);
    const r87a = await db.ruleChange.create({ data: { kind: "MAKE_LIMIT", year: 1987, endYear: 1987, manufacturerId: make, title: "Test limit" } });
    const r87b = await db.ruleChange.create({ data: { kind: "PARITY", year: 1987, title: "Test parity" } });
    const after = await loadRun(db, raceConfig(), "RL", universe);
    const carMake = (r: typeof base) => r.snapshot.races[0]!.cars.find((c) => c.manufacturerId === make)!.make;
    expect(carMake(after).enginePerformance!.value).toBe((carMake(base).enginePerformance?.value ?? 50) - 5);
    expect(after.snapshot.era.equipmentWeight).toBe(Math.max(10, base.snapshot.era.equipmentWeight - 5));
    expect((after.snapshot.notes ?? []).join("\n")).toMatch(/Rule changes in force in this universe: .*Test limit/);

    await db.ruleChange.deleteMany({});
    await db.scheduleChange.deleteMany({});
    await db.season.update({ where: { id: season88.id }, data: { driverPointsSystemId: null, ownerPointsSystemId: null } });
    await db.consequenceProposal.deleteMany({ where: { kind: { in: ["RULE_CHANGE", "TRACK_CHANGE"] } } });
    await db.raceEntry.deleteMany({ where: { raceId: { in: [raceA.id, added.id] } } });
    await db.race.deleteMany({ where: { id: { in: [raceA.id, added.id] } } });
  });
});

describe("crew chiefs", () => {
  it("suggested pairings add the person only on approval; a move updates the register, later entries and the news", async () => {
    const { addStarterCrewChiefs, decideTenure, chiefRatings, chiefsForOffseason } = await import("@/domain/crew-chiefs");
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const { chiefRating } = await import("@/simulation/crew-chiefs");
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    // Suggested pairings: only those whose team is in the register.
    const petty = await db.team.create({ data: { slug: "petty-enterprises", name: "Petty Enterprises" } });
    const { starterEntries } = await import("@/simulation/crew-chiefs");
    const known = new Set((await db.team.findMany({ select: { slug: true } })).map((t) => t.slug));
    const pettys = starterEntries((t) => known.has(t)).length;
    expect(await addStarterCrewChiefs(actor)).toBe(pettys);
    const inman = await db.crewChiefTenure.findFirstOrThrow({ where: { teamId: petty.id, startYear: 1958 } });
    expect(inman).toMatchObject({ status: "PROPOSED", endYear: null, personId: null, personSlug: "dale-inman" });
    expect(await db.person.findUnique({ where: { slug: "dale-inman" } })).toBeNull();
    await decideTenure(actor, inman.id, "APPROVED");
    const dale = await db.person.findUniqueOrThrow({ where: { slug: "dale-inman" } });
    expect(dale.roles).toEqual(["CREW_CHIEF"]);
    expect((await db.crewChiefTenure.findUniqueOrThrow({ where: { id: inman.id } })).personId).toBe(dale.id);
    expect(await addStarterCrewChiefs(actor)).toBe(0);

    // A crew chief at the fixture team through 1987 and on; a second team in 1988.
    const chief = await db.person.create({ data: { slug: "test-chief", firstName: "Test", lastName: "Chief", roles: ["CREW_CHIEF"] } });
    await db.crewChiefTenure.create({ data: { personId: chief.id, teamId: ids.team!, startYear: 1985, endYear: 1990, status: "APPROVED" } });
    const other = await db.team.create({ data: { slug: "chief-test-racing", name: "Chief Test Racing" } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race88 = await db.race.create({ data: { seasonId: season88.id, sequence: 1, slug: "chief-88", name: "Chief Test 200", trackId: race87.trackId, date: new Date("1988-04-01"), round: 1 } });
    const eOld = await db.raceEntry.create({ data: { raceId: race88.id, driverId: ids.lyle!, teamId: ids.team!, carNumber: "55", sortOrder: 0, crewChiefId: chief.id } });
    const eNew = await db.raceEntry.create({ data: { raceId: race88.id, driverId: ids.dewey!, teamId: other.id, carNumber: "56", sortOrder: 1 } });

    // The offseason after 1987 sees him at the fixture team, with a rating from 1987's results.
    const offseason = await chiefsForOffseason(db, 1987);
    const mine = offseason.find((c) => c.id === chief.id)!;
    expect(mine).toMatchObject({ teamId: ids.team, since: 1985, laterTenure: null });
    const rows = await db.raceEntry.findMany({ where: { teamId: ids.team!, finishPosition: { not: null }, race: { resultsState: "PUBLISHED", season: { year: 1987 } } } });
    const expected = chiefRating({ starts: rows.length, top5: rows.filter((e) => e.finishPosition! <= 5).length, wins: rows.filter((e) => e.finishPosition === 1).length });
    expect((await chiefRatings(db, [chief.id], 1988)).get(chief.id)).toBe(expected);
    expect(mine.rating).toBe(expected);
    // Nothing here made him leave, so he is still with the team he came in with.
    expect(offseason.find((c) => c.id === dale.id)).toMatchObject({ teamId: petty.id, since: 1958 });

    // He moves for 1988: the old pairing ends (its real end kept), a new one starts, and the 1988 entries follow.
    const move = await proposeOwnMove(actor, { season: 1988, move: "CREW_CHIEF_MOVE", crewChiefId: chief.id, teamId: other.id, driverId: null, otherDriverId: null, carNumber: null, reason: "Test" });
    expect(move).toMatchObject({ kind: "CREW_CHIEF_CHANGE", title: `Test Chief moves from ${(await db.team.findUniqueOrThrow({ where: { id: ids.team! } })).name} to Chief Test Racing for 1988`, personId: chief.id });
    await decideConsequence(actor, move.id, "APPROVE", null);
    const after = await db.crewChiefTenure.findMany({ where: { personId: chief.id }, orderBy: { startYear: "asc" } });
    expect(after.map((t) => [t.teamId, t.startYear, t.endYear, t.realEndYear, !!t.endedByProposalId, !!t.proposalId])).toEqual([
      [ids.team!, 1985, 1987, 1990, true, false],
      [other.id, 1988, null, null, false, true],
    ]);
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: eOld.id } })).crewChiefId).toBeNull();
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: eNew.id } })).crewChiefId).toBe(chief.id);
    const news = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `chief:${chief.id}:1988` } }, include: { document: true } });
    expect(news?.status, JSON.stringify(news?.checks)).toBe("PUBLISHED");
    expect(news!.document.title).toBe("Test Chief Moves To Chief Test Racing");
    // His career is only what has been run here: 1987, not 1985, 1986 or the planned 1988.
    const { chiefCareers, universeJobs } = await import("@/domain/crew-chiefs");
    expect((await chiefCareers(db, [chief.id])).map((c) => [c.team.slug === "chief-test-racing", c.from, c.to, c.starts])).toEqual([[false, 1987, 1987, rows.length]]);
    expect(await chiefCareers(db, [dale.id])).toEqual([]);
    // A real-life job that would begin while he is at his new team does not happen here.
    const real = await db.crewChiefTenure.create({ data: { personId: chief.id, personSlug: "test-chief", teamId: petty.id, startYear: 1989, endYear: 1995, status: "APPROVED" } });
    expect((await universeJobs(db, [chief.id])).some((t) => t.id === real.id)).toBe(false);
    expect((await chiefsForOffseason(db, 1988)).find((c) => c.id === chief.id)).toMatchObject({ teamId: other.id, laterTenure: null });
    // Results for 1988 put that season in his career at once.
    await db.raceEntry.update({ where: { id: eNew.id }, data: { finishPosition: 1 } });
    await db.race.update({ where: { id: race88.id }, data: { resultsState: "PUBLISHED", resultsPublishedAt: new Date() } });
    expect((await chiefCareers(db, [chief.id])).at(-1)).toMatchObject({ team: { slug: "chief-test-racing" }, from: 1988, to: 1988, starts: 1, wins: 1, top5: 1 });
    await db.race.update({ where: { id: race88.id }, data: { resultsState: "NOT_ENTERED", resultsPublishedAt: null } });

    // He cannot join a second team in the same season.
    const again = await proposeOwnMove(actor, { season: 1988, move: "CREW_CHIEF_MOVE", crewChiefId: chief.id, teamId: petty.id, driverId: null, otherDriverId: null, carNumber: null, reason: "Test" });
    await expect(decideConsequence(actor, again.id, "APPROVE", null)).rejects.toThrow(/is not with this team|Chief Test Racing's crew chief/);

    // Simulations still load with the changes (the effect itself is unit-tested).
    const universe = { currentDate: new Date("2026-01-01"), currentYear: 2026 };
    await (await import("@/simulation/load")).loadRun(db, raceConfig(), "CC", universe);

    await db.consequenceProposal.deleteMany({ where: { kind: "CREW_CHIEF_CHANGE" } });
    await db.raceEntry.deleteMany({ where: { raceId: race88.id } });
    await db.race.delete({ where: { id: race88.id } });
    await db.crewChiefTenure.deleteMany({});
  });
});

describe("teams switching makes", () => {
  it("a team's cars switch make in races still to be run, with the make's car model, a record and news", async () => {
    const { proposeOwnMove } = await import("@/domain/silly-season");
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const from = (await db.raceEntry.findFirstOrThrow({ where: { raceId: race87.id, teamId: ids.team! } })).manufacturerId;
    const to = await db.manufacturer.create({ data: { slug: "switch-motors", name: "Switch Motors", models: { create: { name: "Switcher" } } }, include: { models: true } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race88 = await db.race.create({ data: { seasonId: season88.id, sequence: 1, slug: "switch-88", name: "Switch Test 200", trackId: race87.trackId, date: new Date("1988-04-01"), round: 1 } });
    const mine = await db.raceEntry.create({ data: { raceId: race88.id, driverId: ids.lyle!, teamId: ids.team!, carNumber: "55", sortOrder: 0, manufacturerId: from } });
    await db.raceEntry.create({ data: { raceId: race88.id, driverId: ids.dewey!, teamId: ids.team!, carNumber: "56", sortOrder: 1, manufacturerId: to.id, carModelId: to.models[0]!.id, entryOutcome: "WITHDRAWN" } });
    const before87 = await db.raceEntry.findMany({ where: { raceId: race87.id, teamId: ids.team! }, select: { manufacturerId: true } });

    const p = await proposeOwnMove(actor, { season: 1988, move: "TEAM_MAKE_SWITCH", teamId: ids.team!, manufacturerId: to.id, driverId: null, otherDriverId: null, carNumber: null, reason: "Test" });
    expect(p.kind).toBe("MANUFACTURER_CHANGE");
    expect(p.payload).toMatchObject({ lineup: "TEAM_MAKE_SWITCH", season: 1988, teamId: ids.team, fromManufacturerId: from, toManufacturerId: to.id });
    // Before approval nothing changes.
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: mine.id } })).manufacturerId).toBe(from);
    await decideConsequence(actor, p.id, "APPROVE", null);
    expect(await db.raceEntry.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ manufacturerId: to.id, carModelId: to.models[0]!.id });
    // Published 1987 results are not touched.
    expect(await db.raceEntry.findMany({ where: { raceId: race87.id, teamId: ids.team! }, select: { manufacturerId: true } })).toEqual(before87);
    expect(await db.teamMakeSwitch.findMany({ where: { teamId: ids.team! } })).toMatchObject([{ year: 1988, fromManufacturerId: from, toManufacturerId: to.id, proposalId: p.id }]);
    const news = await db.contentRevision.findFirst({ where: { aiContext: { path: ["articleKey"], equals: `switch:${ids.team}:1988` } }, include: { document: true } });
    expect(news?.status, JSON.stringify(news?.checks)).toBe("PUBLISHED");
    expect(news!.document.title).toMatch(/Switches To Switch Motors$/);
    // Only one switch per team and season.
    const again = await proposeOwnMove(actor, { season: 1988, move: "TEAM_MAKE_SWITCH", teamId: ids.team!, manufacturerId: to.id, driverId: null, otherDriverId: null, carNumber: null, reason: "Test" });
    await expect(decideConsequence(actor, again.id, "APPROVE", null)).rejects.toThrow(/already switches make for 1988/);

    await db.teamMakeSwitch.deleteMany({});
    await db.consequenceProposal.deleteMany({ where: { id: { in: [p.id, again.id] } } });
    await db.raceEntry.deleteMany({ where: { raceId: race88.id } });
    await db.race.delete({ where: { id: race88.id } });
  });
});

describe("crew chief list import", () => {
  it("approves every proposed pairing in one recorded change, adding each person once and offering none again", async () => {
    const { addStarterCrewChiefs, approveAllTenures, decideTenure, starterLeft } = await import("@/domain/crew-chiefs");
    const petty = await db.team.upsert({ where: { slug: "petty-enterprises" }, create: { slug: "petty-enterprises", name: "Petty Enterprises" }, update: {} });
    const driver = await db.person.create({ data: { slug: "maurice-petty", firstName: "Maurice", lastName: "Petty", roles: ["DRIVER"] } });
    const known = new Set((await db.person.findMany({ select: { id: true } })).map((p) => p.id));
    // A pairing of the owner's that overlaps one in the list is not offered a second time.
    const beam = await db.person.create({ data: { slug: "mike-beam", firstName: "Mike", lastName: "Beam", roles: ["CREW_CHIEF"] } });
    known.add(beam.id);
    await db.crewChiefTenure.create({ data: { personId: beam.id, teamId: petty.id, startYear: 1980, endYear: 1982, status: "APPROVED" } });
    expect((await starterLeft()).add.some((s) => s.slug === "mike-beam" && s.team === "petty-enterprises")).toBe(false);
    const added = await addStarterCrewChiefs(actor);
    expect(added).toBeGreaterThan(5);
    expect((await starterLeft()).add).toEqual([]);
    const no = await db.crewChiefTenure.findFirstOrThrow({ where: { personSlug: "steve-hmiel" } });
    await decideTenure(actor, no.id, "REJECTED");

    expect(await approveAllTenures(actor)).toBe(added - 1);
    expect(await db.crewChiefTenure.count({ where: { status: "PROPOSED" } })).toBe(0);
    expect((await db.crewChiefTenure.findUniqueOrThrow({ where: { id: no.id } })).status).toBe("REJECTED");
    const approved = await db.crewChiefTenure.findMany({ where: { status: "APPROVED" }, include: { person: true } });
    for (const t of approved) expect(t.person!.roles).toContain("CREW_CHIEF");
    for (const t of approved.filter((x) => x.personSlug)) expect(t.person!.slug).toBe(t.personSlug);
    expect((await db.person.findUniqueOrThrow({ where: { id: driver.id } })).roles).toEqual(["DRIVER", "CREW_CHIEF"]);
    const made = (await db.person.findMany({ select: { id: true } })).filter((p) => !known.has(p.id)).length;
    const set = await db.changeSet.findFirstOrThrow({ where: { summary: `Approved ${added - 1} proposed crew chief pairings` }, include: { _count: { select: { records: true } } } });
    expect(set._count.records).toBe(added - 1 + made + 1);
    expect(await approveAllTenures(actor)).toBe(0);
    expect((await starterLeft()).add).toEqual([]);
    await db.crewChiefTenure.deleteMany({});
  });
});

describe("crew chief rows of the first list", () => {
  it("become one per job with the full years, once, leaving the owner's own rows alone", async () => {
    const { joinFirstListRows, keepOnlyEntries, starterLeft, updateTenure } = await import("@/domain/crew-chiefs");
    const team = async (slug: string, name: string) => (await db.team.upsert({ where: { slug }, create: { slug, name }, update: {} })).id;
    const [petty, johnson, wood, ellington] = [await team("petty-enterprises", "Petty Enterprises"), await team("junior-johnson-and-associates", "Junior Johnson & Associates"), await team("wood-brothers-racing", "Wood Brothers Racing"), await team("ellington-racing", "Ellington Racing")];
    const person = async (slug: string, firstName: string, lastName: string) => (await db.person.upsert({ where: { slug }, create: { slug, firstName, lastName, roles: ["CREW_CHIEF"] }, update: {} })).id;
    const [runt, shelton] = [await person("runt-pittman", "Runt", "Pittman"), await person("shelton-pittmann", "Shelton", "Pittmann")];
    const row = (personSlug: string | null, teamId: string, startYear: number, endYear: number, status: "APPROVED" | "PROPOSED" | "REJECTED", personId: string | null = null) =>
      db.crewChiefTenure.create({ data: { personSlug, personId, firstName: "A", lastName: "B", teamId, startYear, endYear, status, source: "first" } });
    const kept = await row("leonard-wood", wood, 1979, 1983, "PROPOSED");
    await row("leonard-wood", wood, 1985, 1985, "APPROVED");
    await row("leonard-wood", wood, 1987, 1990, "PROPOSED");
    await row("travis-carter", johnson, 1979, 1979, "PROPOSED");
    await row("steve-hmiel", petty, 1981, 1981, "REJECTED");
    await row("runt-pittman", ellington, 1979, 1981, "APPROVED", runt);
    await row("shelton-pittmann", ellington, 1988, 1988, "APPROVED", shelton);
    const own = await row(null, petty, 1970, 1971, "APPROVED", runt);
    const edited = await row("mike-beam", petty, 1980, 1984, "APPROVED");
    const first = new Set((JSON.parse(readFileSync("scripts/crew-chiefs-first-list.json", "utf8")) as string[]));

    expect((await joinFirstListRows(actor, first, false)).removed).toBe(4);
    expect(await db.crewChiefTenure.count()).toBe(9);
    await joinFirstListRows(actor, first);
    const woods = await db.crewChiefTenure.findMany({ where: { teamId: wood } });
    expect(woods).toMatchObject([{ id: kept.id, startYear: 1953, endYear: 1999, status: "APPROVED", firstName: "Leonard" }]);
    expect(await db.crewChiefTenure.count({ where: { personSlug: "travis-carter" } })).toBe(0);
    expect((await db.crewChiefTenure.findFirstOrThrow({ where: { personSlug: "steve-hmiel" } })).status).toBe("REJECTED");
    expect(await db.crewChiefTenure.findMany({ where: { teamId: ellington } })).toMatchObject([{ personId: runt, startYear: 1979, endYear: 1988 }]);
    expect(await db.person.findUnique({ where: { slug: "shelton-pittmann" } })).toBeNull();
    for (const r of [own, edited]) expect(await db.crewChiefTenure.findUnique({ where: { id: r.id } })).toEqual(r);
    expect((await starterLeft()).add.some((j) => j.slug === "leonard-wood")).toBe(false);

    // The owner's later edit stands on the next deploy.
    await updateTenure(actor, kept.id, { startYear: 1955, endYear: 1990, source: null });
    expect(await joinFirstListRows(actor, first)).toEqual({ jobs: 0, removed: 0 });
    expect(await db.crewChiefTenure.findUniqueOrThrow({ where: { id: kept.id } })).toMatchObject({ startYear: 1955, endYear: 1990 });
    // Then the real-life ends and later jobs go; edited, typed and rejected rows stay.
    const inman = [await row("dale-inman", petty, 1958, 1981, "APPROVED"), await row("dale-inman", petty, 1986, 1990, "APPROVED")];
    expect((await keepOnlyEntries(actor, false)).removed).toBe(2); // and Runt Pittman, whom the owner put at Petty earlier
    await keepOnlyEntries(actor);
    expect(await db.crewChiefTenure.findMany({ where: { personSlug: "dale-inman" } })).toMatchObject([{ id: inman[0]!.id, startYear: 1958, endYear: null, status: "APPROVED" }]);
    expect(await db.crewChiefTenure.findUniqueOrThrow({ where: { id: kept.id } })).toMatchObject({ startYear: 1955, endYear: 1990 });
    for (const r of [own, edited]) expect(await db.crewChiefTenure.findUnique({ where: { id: r.id } })).toEqual(r);
    expect((await db.crewChiefTenure.findFirstOrThrow({ where: { personSlug: "steve-hmiel" } })).status).toBe("REJECTED");
    expect(await keepOnlyEntries(actor)).toEqual({ opened: 0, removed: 0 });
    expect(await joinFirstListRows(actor, first)).toEqual({ jobs: 0, removed: 0 });
    await expect(updateTenure(actor, kept.id, { startYear: 1960, endYear: 1950, source: null })).rejects.toThrow(/before the first/);
    await db.crewChiefTenure.deleteMany({});
  });
});

describe("sponsor list import", () => {
  it("imports the whole starter list as proposals and approves them all in one recorded change", async () => {
    const { addStarterSponsors, approveAllSponsors, starterSponsorsLeft } = await import("@/domain/sponsors");
    const { starterSponsorList } = await import("@/simulation/sponsors");
    await addStarterSponsors(actor);
    expect(await starterSponsorsLeft()).toEqual([]);
    expect(await db.sponsor.count()).toBeGreaterThanOrEqual(starterSponsorList().length);
    const proposed = await db.sponsor.findMany({ where: { status: "PROPOSED" }, select: { id: true } });
    expect(proposed.length).toBeGreaterThan(0);
    expect(await approveAllSponsors(actor)).toBe(proposed.length);
    expect(await db.sponsor.count({ where: { status: "PROPOSED" } })).toBe(0);
    const set = await db.changeSet.findFirstOrThrow({ where: { summary: `Approved ${proposed.length} proposed sponsors` }, include: { _count: { select: { records: true } } } });
    expect(set._count.records).toBe(proposed.length);
    expect(await approveAllSponsors(actor)).toBe(0);
    // Put them back as they were for the tests after this one.
    await db.sponsor.updateMany({ where: { id: { in: proposed.map((p) => p.id) } }, data: { status: "PROPOSED" } });
  });
});

describe("a car withdrawn for its earlier driver", () => {
  it("races again when another driver takes it, and stranded entries can be put back", async () => {
    const { proposeOwnMove, applyLineupChange, restoreWithdrawnEntries } = await import("@/domain/silly-season");
    const { wronglyWithdrawn } = await import("@/domain/death");
    const season87 = await db.season.findUniqueOrThrow({ where: { id: ids.season! } });
    const race87 = await db.race.findUniqueOrThrow({ where: { id: ids.race1! } });
    const season88 = (await db.season.findFirst({ where: { year: 1988, seriesId: season87.seriesId } })) ?? (await db.season.create({ data: { seriesId: season87.seriesId, year: 1988 } }));
    const race = await db.race.create({ data: { seasonId: season88.id, sequence: 96, slug: "seat-test-88", name: "Seat Test 300", trackId: race87.trackId, layoutId: race87.layoutId, date: new Date("1988-06-01"), scheduledLaps: 300, round: 1 } });
    const teamId = ids.team!;
    const entry = await db.raceEntry.create({ data: { raceId: race.id, driverId: ids.dewey!, teamId, carNumber: "11", sortOrder: 0 } });
    const p = await proposeOwnMove(actor, { season: 1988, move: "RETIRE", driverId: ids.dewey!, otherDriverId: null, teamId: null, carNumber: null, reason: "Test retirement" });
    await decideConsequence(actor, p.id, "APPROVE", null);
    expect((await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } })).entryOutcome).toBe("WITHDRAWN");
    // The retired driver's own withdrawn entry is right as it is.
    expect(await wronglyWithdrawn(db, 1988)).toEqual([]);

    // Before the fix: the new driver took the car and it stayed withdrawn.
    await db.raceEntry.update({ where: { id: entry.id }, data: { driverId: ids.lyle! } });
    expect((await wronglyWithdrawn(db, 1988)).map((e) => e.id)).toEqual([entry.id]);
    expect(await restoreWithdrawnEntries(actor, 1988)).toBe(1);
    let after = await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(after.entryOutcome).toBe("UNKNOWN");
    expect(after.notes ?? "").not.toMatch(/Withdrawn/);
    expect(await wronglyWithdrawn(db, 1988)).toEqual([]);

    // Now: seating a driver in the withdrawn car puts it back in the race.
    await db.raceEntry.update({ where: { id: entry.id }, data: { driverId: ids.dewey!, entryOutcome: "WITHDRAWN", notes: "Withdrawn: the driver retired after the 1987 season." } });
    const noop = { created: async () => {}, updated: async () => {}, deleted: async () => {} } as never;
    await db.$transaction((tx) => applyLineupChange(tx, noop, { lineup: "SEAT", season: 1988, driverId: ids.lyle!, teamId, carNumber: "11" } as never));
    after = await db.raceEntry.findUniqueOrThrow({ where: { id: entry.id } });
    expect(after).toMatchObject({ driverId: ids.lyle!, entryOutcome: "UNKNOWN", notes: null });

    await db.person.update({ where: { id: ids.dewey! }, data: { retiredAfterYear: null } });
    await db.raceEntry.delete({ where: { id: entry.id } });
    await db.race.delete({ where: { id: race.id } });
  });
});
