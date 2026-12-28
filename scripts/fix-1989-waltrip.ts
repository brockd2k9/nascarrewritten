/**
 * The administrator's request of December 27, 2026: "put him back in the 17
 * for 1989 and clear the current sim so I can resimulate it". Darrell Waltrip
 * had no 1989 Cup entries although the real 1989 lineup has him in the
 * Hendrick Motorsports No. 17 Chevrolet in 33 of its 34 races.
 *
 *   npx tsx --conditions=react-server scripts/fix-1989-waltrip.ts            # report only
 *   npx tsx --conditions=react-server scripts/fix-1989-waltrip.ts --commit   # clear 1989, then restore him
 *
 * Runs once on production deploys (archive-bootstrap): each step is skipped
 * when its change set exists, so a later simulation of 1989 is never cleared
 * again. A step that cannot run is reported and does not stop the deploy.
 *
 * 1. Clear the simulated 1989 Cup season (src/domain/sim-clear.ts).
 * 2. Put Waltrip back in the No. 17 in every 1989 race the real lineup has
 *    him in, wherever the race has no No. 17 Hendrick car and no Waltrip
 *    entry. If a retirement in this universe kept him out (retired after an
 *    earlier season), it is undone: the administrator wants him racing.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "@/lib/db";
import { audited } from "@/domain/audit";
import { clearSimulatedSeason } from "@/domain/sim-clear";
import { DomainError } from "@/lib/validation/form";

const YEAR = 1989;
const CLEAR = "Cleared the 1989 Cup simulation so the season can be simulated again (administrator request, December 27, 2026)";
const RESTORE = "Put Darrell Waltrip back in the Hendrick Motorsports No. 17 for 1989 (administrator request, December 27, 2026)";
const REASON = 'The administrator asked on December 27, 2026: "put him back in the 17 for 1989 and clear the current sim so I can resimulate it".';
const DRIVER = { slug: "darrell-waltrip", name: "Darrell Waltrip" };
const commit = process.argv.includes("--commit");

type EntryDef = [string, string | null, string | null, string | null];
type RaceDef = { name: string; date: string; entries: EntryDef[] };

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) return console.warn("! No administrator; the 1989 Waltrip fix did not run.");
  const actor = { id: admin.id };
  const season = await db.season.findFirst({ where: { year: YEAR, series: { isPremier: true } }, select: { id: true } });
  if (!season) return console.log(`✓ No ${YEAR} Cup season; nothing to fix`);
  const done = new Set((await db.changeSet.findMany({ where: { summary: { in: [CLEAR, RESTORE] } }, select: { summary: true } })).map((c) => c.summary));
  const person = await db.person.findUnique({ where: { slug: DRIVER.slug }, select: { id: true, deathDate: true, retiredAfterYear: true } });
  if (!person) return console.warn(`! ${DRIVER.name} is not in the register; the 1989 fix did not run.`);
  const plan = await db.seasonPlanItem.findMany({ where: { description: { contains: `real field had ${DRIVER.name}` }, plan: { year: YEAR } }, select: { description: true } }).catch(() => []);
  console.log(`${DRIVER.name}: died ${person.deathDate?.toISOString().slice(0, 10) ?? "—"}, retired after ${person.retiredAfterYear ?? "—"}${plan.length ? `; the ${YEAR} plan says: ${plan[0]!.description}` : ""}`);

  // 1. Clear the simulation.
  const published = await db.race.count({ where: { seasonId: season.id, resultsState: "PUBLISHED" } });
  if (done.has(CLEAR)) console.log(`✓ ${YEAR} simulation already cleared once (later simulations are never cleared automatically)`);
  else if (!published) console.log(`✓ ${YEAR} has no results to clear`);
  else if (!commit) console.log(`${YEAR} has ${published} races with results; run with --commit to clear them.`);
  else {
    try {
      const r = await clearSimulatedSeason(actor, season.id, REASON, CLEAR);
      console.log(`Cleared ${YEAR}: ${r.races} races, ${r.entries} entries, ${r.articles} articles unpublished, ${r.storylines} storylines withdrawn, ${r.proposalsDeclined} proposals declined (${r.runs} runs archived; kept as approved: ${r.approvedKept.proposals} proposals, ${r.approvedKept.storylines} storylines).`);
    } catch (e) {
      if (e instanceof DomainError) return console.warn(`! ${YEAR} not cleared: ${e.message}`);
      throw e;
    }
  }

  // 2. Restore Waltrip, only in races without results.
  if (done.has(RESTORE)) return console.log(`✓ ${DRIVER.name} already restored to the No. 17 for ${YEAR}`);
  if (person.deathDate && person.deathDate.getUTCFullYear() < YEAR + 1) return console.warn(`! ${DRIVER.name} died in this universe; not restored.`);
  const races = await db.race.findMany({ where: { seasonId: season.id }, orderBy: { sequence: "asc" }, include: { entries: { select: { driverId: true, teamId: true, carNumber: true, sortOrder: true } } } });
  if (races.some((r) => r.resultsState === "PUBLISHED")) return console.warn(`! ${YEAR} still has results; ${DRIVER.name} is restored once they are cleared.`);
  const defs = (JSON.parse(readFileSync("docs/canon/expansion-1987-1991/cup-1989.json", "utf8")) as { races: RaceDef[] }).races;
  const team = await db.team.findFirst({ where: { name: "Hendrick Motorsports" }, select: { id: true } });
  const make = await db.manufacturer.findFirst({ where: { slug: "chevrolet" }, select: { id: true } });
  if (!team) return console.warn("! Hendrick Motorsports is not in the register; not restored.");

  const plans: { raceId: string; name: string; sortOrder: number }[] = [];
  const skipped: string[] = [];
  for (const [i, def] of defs.entries()) {
    const mine = def.entries.find((e) => e[0] === DRIVER.name);
    if (!mine) continue;
    const race = races.find((r) => r.sequence === i + 1 && r.date?.toISOString().slice(0, 10) === def.date) ?? races.find((r) => r.date?.toISOString().slice(0, 10) === def.date && r.name === def.name);
    if (!race) {
      skipped.push(`${def.name} (not in the archive)`);
      continue;
    }
    if (race.status === "CANCELLED") continue;
    if (race.entries.some((e) => e.driverId === person.id)) continue;
    if (race.entries.some((e) => e.teamId === team.id && e.carNumber === "17")) {
      skipped.push(`${race.name} (the No. 17 already has a driver)`);
      continue;
    }
    plans.push({ raceId: race.id, name: race.name, sortOrder: Math.max(-1, ...race.entries.map((e) => e.sortOrder)) + 1 });
  }
  console.log(`${DRIVER.name} goes back in the No. 17 in ${plans.length} races${skipped.length ? `; skipped: ${skipped.join("; ")}` : ""}.`);
  if (!commit) return console.log("Run with --commit to restore him.");
  await audited(
    actor,
    RESTORE,
    async (tx, log) => {
      if (person.retiredAfterYear != null && person.retiredAfterYear < YEAR) {
        const before = await tx.person.findUniqueOrThrow({ where: { id: person.id } });
        const after = await tx.person.update({ where: { id: person.id }, data: { retiredAfterYear: null } });
        await log.updated("Person", before, after);
        console.log(`  His retirement after ${person.retiredAfterYear} is undone.`);
      }
      const rows = plans.map((p) => ({ raceId: p.raceId, driverId: person.id, teamId: team.id, carNumber: "17", manufacturerId: make?.id ?? null, sortOrder: p.sortOrder }));
      const created = await tx.raceEntry.createManyAndReturn({ data: rows });
      await log.createdMany("RaceEntry", created);
    },
    { reason: REASON, rebuildStats: async () => false },
  );
  console.log(`Restored ${DRIVER.name} in ${plans.length} ${YEAR} races.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
