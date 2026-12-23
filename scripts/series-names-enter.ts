/**
 * The owner's name for the premier series: NASCAR Winston Cup Series from
 * 1972 on (request of 2026-12-23). Entered in the series' name history, which
 * every page reads; seasons before 1972 keep the name they have.
 *
 *   npx tsx --conditions=react-server scripts/series-names-enter.ts            # say what would be entered
 *   npx tsx --conditions=react-server scripts/series-names-enter.ts --commit   # enter
 *
 * Runs on every production deploy, but enters the name once, so later edits
 * and removals stand.
 */
import "dotenv/config";
import { audited } from "@/domain/audit";
import { db } from "@/lib/db";

const NAME = "NASCAR Winston Cup Series";
const FROM = 1972;

async function main() {
  const series = await db.series.findFirst({ where: { isPremier: true }, include: { names: { orderBy: { startYear: "asc" } } } });
  if (!series) return console.log("! No premier series yet; its name was not entered.");
  const before = await db.changeRecord.count({ where: { entityType: "SeriesName", operation: "CREATE", AND: [{ after: { path: ["name"], equals: NAME } }, { after: { path: ["startYear"], equals: FROM } }] } });
  if (before || series.names.some((n) => n.name === NAME && n.startYear === FROM)) return console.log(`✓ ${NAME} from ${FROM}: already entered`);
  if (!process.argv.includes("--commit")) return console.log(`Would name ${series.name} "${NAME}" from ${FROM} (run with --commit).`);
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  await audited({ id: admin.id }, `The premier series is the ${NAME} from ${FROM}`, async (tx, log) => {
    // An earlier name still in use ends the year before; a later one keeps its years.
    for (const n of series.names) {
      if (n.startYear >= FROM || (n.endYear !== null && n.endYear < FROM)) continue;
      const after = await tx.seriesName.update({ where: { id: n.id }, data: { endYear: FROM - 1 } });
      await log.updated("SeriesName", n, after);
    }
    const next = series.names.find((n) => n.startYear > FROM);
    const row = await tx.seriesName.create({ data: { seriesId: series.id, name: NAME, startYear: FROM, endYear: next ? next.startYear - 1 : null } });
    await log.created("SeriesName", row);
  }, { reason: "The owner's request" });
  console.log(`✓ ${NAME} from ${FROM}: entered`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
