/**
 * Enter the 1949–1979 simulation eras: how often cars broke down, estimated
 * from real results. Everything else about each era stays unknown.
 *
 *   npx tsx --conditions=react-server scripts/eras-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/eras-enter.ts --commit   # enter
 *
 * Runs on every production deploy. Each era is entered once, so later edits
 * and deletions stand, and never over an era an administrator already made.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { createEra } from "@/domain/sim-config";
import { eraOverlap } from "@/simulation/era";

/** First and last season, failure rate (50 = the model's ordinary rate), share of real entries that broke down. */
const ERAS = [
  [1949, 1959, 210, "about 3 in 10 (1954–1959; most earlier retirements have no recorded reason)"],
  [1960, 1963, 170, "about 1 in 3"],
  [1964, 1971, 180, "about 4 in 10"],
  [1972, 1979, 95, "about 3 to 4 in 10"],
] as const;

async function main() {
  const commit = process.argv.includes("--commit");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  for (const [startYear, endYear, value, share] of ERAS) {
    const name = `Breakdowns ${startYear}–${endYear}`;
    if (await db.changeSet.count({ where: { summary: `Simulation era: ${name}` } })) {
      console.log(`✓ ${name} already entered`);
      continue;
    }
    const clash = eraOverlap(await db.simEra.findMany(), { startYear, endYear });
    if (clash) {
      console.log(`! ${name} not entered: "${clash.name}" (${clash.startYear}–${clash.endYear}) already covers some of those seasons`);
      continue;
    }
    if (commit) {
      const note = `Set so that simulated cars break down about as often as real ones did: ${share}.`;
      await createEra({ id: admin.id }, { name, startYear, endYear, settings: { mechanicalFailureRate: { value, basis: "ESTIMATED", note } }, notes: "Only the breakdown rate is set. Other settings are unknown and use the model's defaults." });
    }
    console.log(`${commit ? "Entered" : "Would enter"} ${name}: failure rate ${value}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
