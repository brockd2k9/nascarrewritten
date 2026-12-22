/**
 * Give seasons whose results came from an approved simulation the points
 * system that simulation was scored with, where the season has none. Without
 * one the public standings show 0 points. (Approving a simulation now does
 * this itself; this catches up the ones approved before.)
 *
 *   npx tsx --conditions=react-server scripts/sim-points-enter.ts            # say what would be set
 *   npx tsx --conditions=react-server scripts/sim-points-enter.ts --commit   # set
 *
 * Runs on every production deploy. A season that has, or ever had, a points
 * system is left alone, so an administrator's own choice stands.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { audited } from "@/domain/audit";
import { adoptPointsSystem } from "@/domain/sim-apply";

async function main() {
  const commit = process.argv.includes("--commit");
  const seasons = await db.season.findMany({ where: { driverPointsSystemId: null, isLocked: false }, select: { id: true, year: true } });
  const todo: { year: number; runId: string }[] = [];
  for (const s of seasons) {
    // The latest simulation entered for the season that was scored.
    const runs = await db.simulationRun.findMany({ where: { appliedAt: { not: null }, seasonId: s.id }, orderBy: { appliedAt: "desc" }, select: { id: true, inputSnapshot: true } });
    const run = runs.find((r) => (r.inputSnapshot as { points?: { systemName?: string | null } }).points?.systemName);
    if (!run) continue;
    const history = await db.changeRecord.findMany({ where: { entityType: "Season", entityId: s.id }, select: { before: true, after: true } });
    const had = history.some((h) => [h.before, h.after].some((v) => (v as { driverPointsSystemId?: string | null } | null)?.driverPointsSystemId));
    if (!had) todo.push({ year: s.year, runId: run.id });
  }
  if (!todo.length) return console.log("✓ No simulated season is missing its points system");
  if (!commit) return console.log(`Would set the points system of ${todo.map((t) => t.year).join(", ")} (run with --commit).`);
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  await audited(
    { id: admin.id },
    "Seasons given the points system of their approved simulations",
    async (tx, log) => {
      for (const t of todo) console.log(`${t.year}: ${(await adoptPointsSystem(tx, log, t.runId)) ?? "that points system no longer exists; not set"}`);
    },
    { rebuildStats: true },
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
