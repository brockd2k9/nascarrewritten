/**
 * Add the owner's ready-made points systems to the register, so they can be
 * chosen for a season or a simulation. No season is changed.
 *
 *   npx tsx --conditions=react-server scripts/points-systems-enter.ts            # say what would be added
 *   npx tsx --conditions=react-server scripts/points-systems-enter.ts --commit   # add
 *
 * Runs on every production deploy. Each is added once, so later edits,
 * renames and deletions stand.
 */
import "dotenv/config";
import { audited } from "@/domain/audit";
import { db } from "@/lib/db";
import { WINSTON_CUP_POINTS } from "@/stats/presets";

const SYSTEMS = [
  {
    slug: "winston-cup-points",
    name: "Winston Cup Points",
    description: "The Winston Cup scale with 190 to the winner instead of 175: 170 for 2nd, then 5 fewer each place to 6th, 4 fewer to 11th, 3 fewer after that; +5 for leading a lap, +5 for leading the most laps.",
    rules: WINSTON_CUP_POINTS,
  },
];

async function main() {
  const commit = process.argv.includes("--commit");
  for (const s of SYSTEMS) {
    const there = await db.pointsSystem.count({ where: { OR: [{ slug: s.slug }, { name: s.name }] } });
    const before = await db.changeRecord.count({ where: { entityType: "PointsSystem", operation: "CREATE", after: { path: ["slug"], equals: s.slug } } });
    if (there || before) {
      console.log(`✓ ${s.name}: already added`);
      continue;
    }
    if (!commit) {
      console.log(`Would add ${s.name} (run with --commit).`);
      continue;
    }
    const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
    if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
    await audited({ id: admin.id }, `Created points system ${s.name}`, async (tx, log) => {
      const row = await tx.pointsSystem.create({ data: { slug: s.slug, name: s.name, description: s.description, kind: "COMPOSITE", rules: s.rules as never } });
      await log.created("PointsSystem", row);
    }, { reason: "The owner's request" });
    console.log(`✓ ${s.name}: added`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
