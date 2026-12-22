/**
 * Fill in the finishing intervals (seconds behind the winner for lead-lap
 * cars) of races whose results came from an approved simulation entered in
 * the archive before entries stored an interval. The seconds are the
 * simulation's own; nothing else about a race changes.
 *
 *   npx tsx --conditions=react-server scripts/sim-intervals-enter.ts            # say what would be filled
 *   npx tsx --conditions=react-server scripts/sim-intervals-enter.ts --commit   # fill
 *
 * Runs on every production deploy and fills only what is empty. For each race
 * it uses the last simulation entered for it, and only for a car whose
 * finishing position and laps still match that simulation (a result an
 * administrator corrected afterwards is left alone).
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { audited } from "@/domain/audit";
import { intervalOf, withLeadLapSeconds } from "@/domain/sim-apply";
import type { SimulationReport, SimulationSnapshot } from "@/simulation/run";

const SUMMARY = "Filled finishing intervals from simulations entered in the archive";

async function main() {
  const commit = process.argv.includes("--commit");
  const runs = await db.simulationRun.findMany({
    where: { appliedAt: { not: null } },
    orderBy: { appliedAt: "desc" },
    select: { id: true, title: true, inputSnapshot: true, report: true },
  });
  if (!runs.length) return console.log("✓ No simulations in the archive: no intervals to fill");

  const done = new Set<string>(); // archive races already taken by a later run
  const updates: { id: string; seconds: number }[] = [];
  for (const run of runs) {
    const snap = run.inputSnapshot as unknown as SimulationSnapshot;
    const races = snap.races.filter((r) => r.config.archiveRaceId && !done.has(r.config.archiveRaceId));
    if (!races.length) continue;
    const report = await withLeadLapSeconds(snap, run.report as unknown as SimulationReport);
    for (const cfg of races) {
      const raceId = cfg.config.archiveRaceId!;
      done.add(raceId);
      const sim = report.races.find((r) => r.key === cfg.config.key);
      if (!sim) continue;
      const entries = new Map((await db.raceEntry.findMany({ where: { raceId }, select: { id: true, finishPosition: true, lapsCompleted: true, intervalSeconds: true } })).map((e) => [e.id, e]));
      for (const r of sim.results) {
        const e = r.key.startsWith("e") ? entries.get(r.key.slice(1)) : undefined;
        const seconds = intervalOf(r);
        if (!e || seconds == null || e.intervalSeconds != null) continue;
        if (e.finishPosition !== r.finishPosition || e.lapsCompleted !== r.lapsCompleted) continue;
        updates.push({ id: e.id, seconds });
      }
    }
  }
  if (!updates.length) return console.log("✓ Finishing intervals already filled");
  if (!commit) return console.log(`Would fill ${updates.length} finishing intervals (run with --commit).`);

  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  await audited(admin, SUMMARY, async (tx, log) => {
    for (const u of updates) {
      const before = await tx.raceEntry.findUniqueOrThrow({ where: { id: u.id } });
      const after = await tx.raceEntry.update({ where: { id: u.id }, data: { intervalSeconds: u.seconds } });
      await log.updated("RaceEntry", before, after);
    }
  });
  console.log(`✓ Filled ${updates.length} finishing intervals`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
