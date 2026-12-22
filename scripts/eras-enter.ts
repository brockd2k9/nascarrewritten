/**
 * Enter the 1949–1991 simulation eras: how often cars broke down and how far
 * they fell off the lead lap, estimated from real results. Everything else about each era stays unknown.
 *
 *   npx tsx --conditions=react-server scripts/eras-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/eras-enter.ts --commit   # enter
 *
 * Runs on every production deploy. Each era is entered once, so later edits
 * and deletions stand, and never over an era an administrator already made.
 * Eras entered before the lead-lap setting existed get it added, also once.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { createEra, updateEra } from "@/domain/sim-config";
import { eraOverlap, eraSettingsSchema } from "@/simulation/era";

/**
 * First and last season; failure rate (50 = the model's ordinary rate) and the
 * share of real entries that broke down; % of a lap a mid-field car lost each
 * lap, and what real results show of it.
 */
const ERAS = [
  [1949, 1959, 210, "about 3 in 10 (1954–1959; most earlier retirements have no recorded reason)", 9, "about 2 cars finished on the lead lap, with 5th place typically 3 to 6 laps down"],
  [1960, 1963, 170, "about 1 in 3", 8, "about 2 cars finished on the lead lap, with 5th place typically 4 or 5 laps down"],
  [1964, 1971, 180, "about 4 in 10", 8, "about 2 cars finished on the lead lap, with 5th place typically 5 to 9 laps down"],
  [1972, 1979, 95, "about 3 to 4 in 10", 6, "2 or 3 cars finished on the lead lap, with 5th place typically 2 to 8 laps down"],
  [1980, 1982, 78, "about 1 in 3", 4.5, "3 or 4 cars finished on the lead lap, with 5th place typically 1 lap down"],
  [1983, 1985, 75, "about 3 in 10", 4.2, "4 or 5 cars finished on the lead lap, with 5th place typically 1 lap down"],
  [1986, 1988, 68, "about 1 in 4", 2.6, "6 to 8 cars finished on the lead lap"],
  [1989, 1991, 45, "about 1 in 5", 2, "8 to 10 cars finished on the lead lap"],
] as const;

const OLD_NOTES = "Only the breakdown rate is set. Other settings are unknown and use the model's defaults.";
const NOTES = "Only the breakdown rate and falling off the lead lap are set. Other settings are unknown and use the model's defaults.";

/** Has this era ever carried the lead-lap setting? If so, its value now (or its absence) is the administrator's choice. */
async function hadGaps(id: string) {
  const changes = await db.changeRecord.findMany({ where: { entityType: "SimEra", entityId: id }, select: { after: true } });
  return changes.some((c) => "fieldGaps" in ((c.after as { settings?: object } | null)?.settings ?? {}));
}

async function main() {
  const commit = process.argv.includes("--commit");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  for (const [startYear, endYear, value, share, gaps, seen] of ERAS) {
    const name = `Breakdowns ${startYear}–${endYear}`;
    const fieldGaps = { value: gaps, basis: "ESTIMATED" as const, note: `Set so that simulated fields spread out about as much as real ones did: ${seen}.` };
    if (await db.changeSet.count({ where: { summary: `Simulation era: ${name}` } })) {
      const era = await db.simEra.findFirst({ where: { name, startYear, endYear } });
      if (!era || (await hadGaps(era.id))) console.log(`✓ ${name} already entered`);
      else {
        const settings = { ...eraSettingsSchema.parse(era.settings), fieldGaps };
        if (commit) await updateEra({ id: admin.id }, era.id, { name, startYear, endYear, settings, notes: era.notes === OLD_NOTES ? NOTES : era.notes }, "Fewer cars on the lead lap before the 1980s, requested by the administrator on December 22, 2026");
        console.log(`${commit ? "Added" : "Would add"} the lead-lap setting to ${name}: ${gaps}`);
      }
      continue;
    }
    const clash = eraOverlap(await db.simEra.findMany(), { startYear, endYear });
    if (clash) {
      console.log(`! ${name} not entered: "${clash.name}" (${clash.startYear}–${clash.endYear}) already covers some of those seasons`);
      continue;
    }
    if (commit) {
      const note = `Set so that simulated cars break down about as often as real ones did: ${share}.`;
      await createEra({ id: admin.id }, { name, startYear, endYear, settings: { mechanicalFailureRate: { value, basis: "ESTIMATED", note }, fieldGaps }, notes: NOTES });
    }
    console.log(`${commit ? "Entered" : "Would enter"} ${name}: failure rate ${value}, lead-lap setting ${gaps}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
