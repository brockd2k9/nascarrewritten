import "server-only";
import type { Tx } from "@/lib/db";
import { DomainError } from "@/lib/validation/form";
import { cautionRows } from "@/simulation/cautions";
import type { RunConfig } from "@/simulation/config";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";
import type { CarResult, RaceSimResult } from "@/simulation/types";
import { analyzeOneRace } from "@/stats/db";
import type { ChangeLog } from "./audit";
import { removeFromLaterSeasons } from "./death";
import { raiseDeathRipples } from "./ripples";
import { assertSeasonWritable } from "./seasons";
import { missingSeconds } from "./sim-intervals";

/**
 * Entering an approved simulation in the archive as canon (the user's rule:
 * approved simulations become canon history). For each simulated archive
 * race, the simulated results replace the race's results and its result
 * facts (pole, lap leaders, cautions, lead changes, margin); everything is
 * recorded in the caller's ChangeSet, the race must stay valid, and the
 * statistics are rebuilt in the same transaction (audited → rebuildStats).
 * Published content that depends on the race is flagged for review by the
 * audit layer; nothing is rewritten automatically.
 *
 * Only runs that simulated archive races from their own entry lists can be
 * entered: every simulated car is then an existing entry. Facts the
 * simulator does not produce (prize money, average speed, duration, fastest
 * lap) are cleared rather than left describing the replaced result.
 */

type RunRow = { id: string; status: string; appliedAt: Date | null; config: unknown; inputSnapshot: unknown; report: unknown; validation: unknown };

/** Why a run cannot be entered in the archive, or null when it can. */
export function whyNotApplicable(run: Pick<RunRow, "config" | "inputSnapshot" | "report" | "validation">): string | null {
  const config = run.config as RunConfig;
  const snap = run.inputSnapshot as SimulationSnapshot;
  if (!run.report) return "The simulation has no results.";
  if ((run.validation as { ok?: boolean } | null)?.ok === false) return "The simulation failed validation.";
  if (config.participants) return "It used its own participant list. Only simulations of archive races with their own entry lists can be entered in the archive.";
  const missing = snap.races.filter((r) => !r.config.archiveRaceId);
  if (missing.length) return "It simulated a custom race that is not in the archive, so there is no race record to enter it in.";
  return null;
}

const entryIdOf = (key: string) => (key.startsWith("e") ? key.slice(1) : null);

interface EntryUpdate {
  id: string;
  entryOutcome: string;
  qualifyingPosition: number | null;
  qualifyingSpeedMph: number | null;
  startPosition: number | null;
  finishPosition: number | null;
  lapsCompleted: number | null;
  lapsLed: number | null;
  intervalSeconds: number | null;
  ledLap: boolean | null;
  finishStatusText: string | null;
  finishStatusCategory: string | null;
}

/** Write a race's entry results in one statement (qualifying time and prize money are cleared: the simulator has none). */
async function updateEntries(tx: Tx, rows: EntryUpdate[]) {
  if (!rows.length) return;
  const n = await tx.$executeRaw`
    UPDATE "RaceEntry" AS e SET
      "entryOutcome" = v."entryOutcome"::"EntryOutcome",
      "qualifyingPosition" = v."qualifyingPosition",
      "qualifyingSpeedMph" = v."qualifyingSpeedMph",
      "qualifyingTimeSec" = NULL,
      "startPosition" = v."startPosition",
      "finishPosition" = v."finishPosition",
      "lapsCompleted" = v."lapsCompleted",
      "lapsLed" = v."lapsLed",
      "intervalSeconds" = v."intervalSeconds",
      "ledLap" = v."ledLap",
      "finishStatusText" = v."finishStatusText",
      "finishStatusCategory" = v."finishStatusCategory"::"FinishStatusCategory",
      "prizeMoney" = NULL,
      "updatedAt" = now()
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS v(
      id text, "entryOutcome" text, "qualifyingPosition" integer, "qualifyingSpeedMph" numeric, "startPosition" integer, "finishPosition" integer,
      "lapsCompleted" integer, "lapsLed" integer, "intervalSeconds" numeric, "ledLap" boolean, "finishStatusText" text, "finishStatusCategory" text)
    WHERE e.id = v.id`;
  if (n !== rows.length) throw new DomainError("An entry changed while the simulation was being entered. Reload the page and try again.");
}

function margin(results: CarResult[]): { text: string | null; laps: number | null; seconds: number | null } {
  const second = results.find((r) => r.finishPosition === 2);
  if (!second || second.behindLaps == null) return { text: null, laps: null, seconds: null };
  if (second.behindLaps > 0) return { text: `${second.behindLaps} lap${second.behindLaps === 1 ? "" : "s"}`, laps: second.behindLaps, seconds: null };
  if (second.behindSeconds == null) return { text: null, laps: 0, seconds: null };
  return { text: `${second.behindSeconds.toFixed(3)} seconds`, laps: 0, seconds: second.behindSeconds };
}

/** Seconds behind the winner for a car on the lead lap; null for the winner and for cars laps down. */
export function intervalOf(r: Pick<CarResult, "finishPosition" | "behindLaps" | "behindSeconds">): number | null {
  if (r.finishPosition == null || r.finishPosition === 1 || r.behindLaps !== 0 || r.behindSeconds == null) return null;
  return Math.max(0.001, Number(r.behindSeconds.toFixed(3)));
}

async function applyRace(tx: Tx, log: ChangeLog, raceId: string, sim: RaceSimResult) {
  const race = await tx.race.findUnique({ where: { id: raceId }, include: { layout: { select: { lengthMiles: true } }, entries: true, cautionPeriods: { include: { involved: true } }, leadSegments: true } });
  if (!race) throw new DomainError(`${sim.name}: the archive race no longer exists.`);
  await assertSeasonWritable(tx, race.seasonId);

  const byId = new Map(race.entries.map((e) => [e.id, e]));
  const resultFor = new Map<string, CarResult>();
  for (const r of sim.results) {
    const id = entryIdOf(r.key);
    if (!id || !byId.has(id)) throw new DomainError(`${sim.name}: ${r.driverName}'s entry is no longer on the race's entry list. Re-run the simulation with the current entry list.`);
    resultFor.set(id, r);
  }

  // 1. Free every position first, so the new order never collides with the old.
  await tx.raceEntry.updateMany({ where: { raceId }, data: { finishPosition: null, startPosition: null, qualifyingPosition: null } });
  // Pole / most-led / fastest-lap links and lap leaders point at entries; reset them before the entries change.
  await tx.race.update({ where: { id: raceId }, data: { poleEntryId: null, mostLapsLedEntryId: null, fastestLapEntryId: null } });
  for (const seg of race.leadSegments) {
    await tx.leadSegment.delete({ where: { id: seg.id } });
    await log.deleted("LeadSegment", seg);
  }
  for (const c of race.cautionPeriods) {
    const { involved, ...row } = c;
    await tx.caution.delete({ where: { id: c.id } });
    await log.deleted("Caution", { ...row, involved: involved.map((d) => d.personId) } as { id: string });
  }

  // 2. Entries: the simulated result replaces the recorded one. An entry the
  // simulation left out — the driver had died before the race — did not start.
  // (Withdrawn and did-not-start entries were never simulated.) One statement
  // for the race's whole field: one query each would mean thousands of round
  // trips to the database for a season.
  const updates: EntryUpdate[] = [];
  for (const [id, r] of resultFor) {
    const started = r.outcome !== "DID_NOT_QUALIFY";
    updates.push({
      id,
      entryOutcome: r.outcome,
      qualifyingPosition: r.qualifyingPosition,
      qualifyingSpeedMph: r.qualifyingSpeedMph ?? null,
      startPosition: started ? r.startPosition : null,
      finishPosition: started ? r.finishPosition : null,
      lapsCompleted: started ? r.lapsCompleted : null,
      lapsLed: started ? r.lapsLed : null,
      intervalSeconds: started ? intervalOf(r) : null,
      ledLap: started ? r.lapsLed > 0 : null,
      finishStatusText: started ? r.status : null,
      finishStatusCategory: started ? (r.statusCategory ?? "UNKNOWN") : null,
    });
  }
  for (const before of race.entries) {
    if (resultFor.has(before.id) || before.entryOutcome === "WITHDRAWN" || before.entryOutcome === "DID_NOT_START") continue;
    updates.push({ id: before.id, entryOutcome: "DID_NOT_START", qualifyingPosition: null, qualifyingSpeedMph: null, startPosition: null, finishPosition: null, lapsCompleted: null, lapsLed: null, intervalSeconds: null, ledLap: null, finishStatusText: null, finishStatusCategory: null });
  }
  await updateEntries(tx, updates);
  const afters = new Map((await tx.raceEntry.findMany({ where: { id: { in: updates.map((u) => u.id) } } })).map((e) => [e.id, e]));
  await log.updatedMany("RaceEntry", updates.map((u) => ({ before: byId.get(u.id)!, after: afters.get(u.id)! })));

  // 3. Lap leaders and cautions from the simulation.
  if (sim.lapLeaders.length) {
    const segs = await tx.leadSegment.createManyAndReturn({ data: sim.lapLeaders.map((l) => ({ raceId, entryId: entryIdOf(l.key)!, fromLap: l.fromLap, toLap: l.toLap })) });
    await log.createdMany("LeadSegment", segs);
  }
  const rows = cautionRows(sim.events, sim.actualLaps);
  const mentioned = [...new Set(rows.flatMap((r) => r.personIds))];
  const known = new Set(mentioned.length ? (await tx.person.findMany({ where: { id: { in: mentioned } }, select: { id: true } })).map((p) => p.id) : []);
  for (const row of rows) {
    const { personIds, ...data } = row;
    const c = await tx.caution.create({ data: { raceId, ...data, involved: { create: personIds.filter((id) => known.has(id)).map((personId) => ({ personId })) } } });
    await log.created("Caution", c);
  }

  // 4. The race's result facts.
  const pole = sim.poleKey ? entryIdOf(sim.poleKey) : null;
  const maxLed = Math.max(0, ...sim.results.map((r) => r.lapsLed));
  const topLeaders = sim.results.filter((r) => r.lapsLed === maxLed && maxLed > 0);
  const m = margin(sim.results);
  const length = race.layout?.lengthMiles != null ? Number(race.layout.lengthMiles) : null;
  const after = await tx.race.update({
    where: { id: raceId },
    data: {
      status: "COMPLETED",
      actualLaps: sim.actualLaps,
      actualDistanceMiles: length != null ? Number((length * sim.actualLaps).toFixed(2)) : null,
      shortenedReason: sim.shortened ? sim.shortenedReason : null,
      cautions: sim.cautions,
      cautionLaps: sim.cautionLaps,
      leadChanges: sim.leadChanges,
      leaders: sim.leaders,
      marginOfVictory: m.text,
      marginLaps: m.laps,
      marginSeconds: m.seconds,
      averageSpeedMph: null,
      durationSeconds: null,
      poleEntryId: pole,
      poleNotAwarded: false,
      poleMethod: sim.poleMethod,
      mostLapsLedEntryId: topLeaders.length === 1 ? entryIdOf(topLeaders[0]!.key) : null,
      lapLeadersComplete: true,
      fastestLapEntryId: null,
      fastestLapTimeSec: null,
      fastestLapSpeedMph: null,
      fastestLapNumber: null,
      canonStatus: race.canonStatus === "INVENTED" ? "INVENTED" : "ALTERED",
      resultsState: "PUBLISHED",
      resultsPublishedAt: race.resultsState === "PUBLISHED" ? race.resultsPublishedAt : new Date(),
    },
  });
  const { entries: _e, cautionPeriods: _c, leadSegments: _l, layout: _y, ...raceBefore } = race;
  void _e;
  void _c;
  void _l;
  void _y;
  await log.updated("Race", raceBefore, after);

  // 5. Canon must stay valid.
  const a = await analyzeOneRace(tx, raceId);
  const errors = (a?.analysis.stat.issues ?? []).filter((i) => i.level === "error").map((i) => i.message);
  if (errors.length) throw new DomainError(`${sim.name}: the simulated result would leave the race invalid. Nothing was changed.\n• ${errors.join("\n• ")}`);
}

/**
 * The report with seconds for every lead-lap car. Runs made before lap times
 * were estimated stored none; they are worked out by replaying the run from
 * its own snapshot and seed (used only where the replay finishes the same).
 */
export async function withLeadLapSeconds(snap: SimulationSnapshot, report: SimulationReport): Promise<SimulationReport> {
  const lacking = (c: CarResult) => c.finishPosition !== 1 && c.behindLaps === 0 && c.behindSeconds == null;
  if (!report.races.some((r) => r.results.some(lacking))) return report;
  const seconds = await missingSeconds(snap, report);
  return { ...report, races: report.races.map((r) => ({ ...r, results: r.results.map((c) => (lacking(c) ? { ...c, behindSeconds: seconds[`${r.key}|${c.key}`] ?? null } : c)) })) };
}

/**
 * Approved results are scored the way they were approved: seasons in the run
 * without a points system take the one the simulation was scored with, so the
 * public standings match. A system the season already has is kept. Returns the
 * system's name when one was set.
 */
export async function adoptPointsSystem(tx: Tx, log: ChangeLog, runId: string): Promise<string | null> {
  const run = await tx.simulationRun.findUniqueOrThrow({ where: { id: runId }, select: { config: true, inputSnapshot: true } });
  const snap = run.inputSnapshot as unknown as SimulationSnapshot;
  if (!snap.points.systemName) return null;
  const chosen = (run.config as RunConfig).pointsSystemId;
  const system = await tx.pointsSystem.findFirst({ where: chosen ? { id: chosen } : { name: snap.points.systemName }, select: { id: true, name: true } });
  if (!system) return null;
  const raceIds = snap.races.map((r) => r.config.archiveRaceId).filter((x): x is string => !!x);
  const seasons = await tx.season.findMany({ where: { driverPointsSystemId: null, races: { some: { id: { in: raceIds } } } } });
  for (const before of seasons) {
    const after = await tx.season.update({ where: { id: before.id }, data: { driverPointsSystemId: system.id, ownerPointsSystemId: before.ownerPointsSystemId ?? system.id } });
    await log.updated("Season", before, after);
  }
  return seasons.length ? system.name : null;
}

/** Enter an approved run in the archive (inside an audited transaction with rebuildStats). */
export async function applyRunInTx(tx: Tx, log: ChangeLog, actorId: string, runId: string) {
  const run = await tx.simulationRun.findUniqueOrThrow({ where: { id: runId }, select: { id: true, status: true, appliedAt: true, config: true, inputSnapshot: true, report: true, validation: true } });
  if (run.status !== "APPROVED") throw new DomainError("Only an approved simulation can be entered in the archive.");
  if (run.appliedAt) throw new DomainError("This simulation is already in the archive.");
  const why = whyNotApplicable(run);
  if (why) throw new DomainError(`This simulation cannot be entered in the archive: ${why}`);
  const snap = run.inputSnapshot as unknown as SimulationSnapshot;
  const report = await withLeadLapSeconds(snap, run.report as unknown as SimulationReport);
  for (const sim of report.races) {
    const cfg = snap.races.find((r) => r.config.key === sim.key)?.config;
    await applyRace(tx, log, cfg!.archiveRaceId!, sim);
  }
  await adoptPointsSystem(tx, log, runId);
  // A driver fatally injured in a simulated race: the death goes on the
  // driver's record (date and place of the race). It replaces any date on file.
  for (const sim of report.races) {
    for (const r of sim.results.filter((c) => c.fatal && c.personId)) {
      const raceId = snap.races.find((x) => x.config.key === sim.key)!.config.archiveRaceId!;
      await recordDeath(tx, log, r.personId!, raceId);
      // ...and the driver is taken out of every later race still to be run.
      await removeFromLaterSeasons(tx, log, r.personId!);
      // ...and what it means for the family and teams connected to the driver is asked, not decided.
      const year = (await tx.race.findUniqueOrThrow({ where: { id: raceId }, select: { season: { select: { year: true } } } })).season.year;
      await raiseDeathRipples(tx, log, r.personId!, year);
    }
  }
  // A season whose every race now has its results is complete: its champion
  // is decided by the standings (the season recap names the champion).
  const seasonIds = await tx.race.findMany({ where: { id: { in: snap.races.map((r) => r.config.archiveRaceId!) } }, select: { seasonId: true }, distinct: ["seasonId"] });
  for (const { seasonId } of seasonIds) {
    const season = await tx.season.findUniqueOrThrow({ where: { id: seasonId } });
    if (season.status === "COMPLETE") continue;
    const races = await tx.race.findMany({ where: { seasonId }, select: { status: true, resultsState: true } });
    if (!races.length || !races.every((r) => r.status === "CANCELLED" || (r.status === "COMPLETED" && r.resultsState === "PUBLISHED"))) continue;
    const after = await tx.season.update({ where: { id: seasonId }, data: { status: "COMPLETE" } });
    await log.updated("Season", season, after);
  }
  const n = await tx.simulationRun.updateMany({ where: { id: runId, appliedAt: null }, data: { appliedAt: new Date(), appliedById: actorId } });
  if (n.count !== 1) throw new DomainError("This simulation was entered a moment ago by someone else. Reload the page.");
  await log.updated("SimulationRun", { id: runId, appliedAt: null } as { id: string }, { id: runId, appliedAt: new Date().toISOString() } as unknown as { id: string });
  return report.races.length;
}


async function recordDeath(tx: Tx, log: ChangeLog, personId: string, raceId: string) {
  const race = await tx.race.findUniqueOrThrow({ where: { id: raceId }, select: { date: true, datePrecision: true, season: { select: { year: true } }, track: { select: { name: true, city: true, state: true } } } });
  const before = await tx.person.findUnique({ where: { id: personId } });
  if (!before) return;
  const place = [race.track.name, race.track.city, race.track.state].filter(Boolean).join(", ");
  const date = race.date ?? new Date(Date.UTC(race.season.year, 0, 1));
  const after = await tx.person.update({ where: { id: personId }, data: { deathDate: date, deathDatePrecision: race.date ? race.datePrecision : "YEAR", deathPlace: place } });
  await log.updated("Person", before, after);
}
