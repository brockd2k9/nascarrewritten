import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import { estimateLaps } from "@/simulation/load";
import { runSimulation, type SimulationReport, type SimulationSnapshot } from "@/simulation/run";
import { MODEL_VERSION } from "@/simulation/types";

/**
 * Runs made before lap times were estimated stored no seconds for lead-lap
 * cars. Work them out for display by replaying the run from its own snapshot
 * and seed; the stored run, its checksums and the archive are never changed.
 * A replayed race is used only where it finishes exactly as the stored one.
 */
export async function missingSeconds(snapshot: SimulationSnapshot, report: SimulationReport): Promise<Record<string, number>> {
  if (snapshot.modelVersion !== MODEL_VERSION) return {};
  const snap = structuredClone(snapshot);
  await estimateLaps(db, snap.races.map((r) => r.config));
  const replay = await runSimulation(snap);
  const out: Record<string, number> = {};
  const order = (r: SimulationReport["races"][number]) => r.results.map((c) => `${c.key}:${c.finishPosition}:${c.lapsCompleted}`).join();
  report.races.forEach((race, i) => {
    const again = replay.races[i];
    if (!again || order(again) !== order(race)) return;
    race.results.forEach((c, j) => {
      const s = again.results[j]!.behindSeconds;
      if (needsSeconds(c) && s != null) out[`${race.key}|${c.key}`] = s;
    });
  });
  return out;
}

const needsSeconds = (c: { behindLaps?: number | null; behindSeconds?: number | null }) => c.behindLaps === 0 && c.behindSeconds == null;

/** The report with every lead-lap gap in seconds. A finished run never changes, so the replay is done once. */
export async function withSeconds(run: { id: string; resultChecksum: string | null; inputSnapshot: unknown; report: unknown }): Promise<SimulationReport> {
  const report = run.report as SimulationReport;
  if (!report.races.some((r) => r.results.some(needsSeconds))) return report;
  const seconds = await unstable_cache(() => missingSeconds(run.inputSnapshot as SimulationSnapshot, report), ["sim-seconds-1", run.id, run.resultChecksum ?? ""])();
  return {
    ...report,
    races: report.races.map((r) => ({ ...r, results: r.results.map((c) => (needsSeconds(c) ? { ...c, behindSeconds: seconds[`${r.key}|${c.key}`] ?? null } : c)) })),
  };
}
