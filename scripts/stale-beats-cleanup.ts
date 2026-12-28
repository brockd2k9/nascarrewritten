/**
 * Remove storyline chapters whose results are gone: chapters approved from a
 * simulation that was later cleared from the archive or replaced by a later
 * approved simulation, which made seasons such as 1987 appear more than once
 * in a storyline. Requested by the administrator on December 28, 2026.
 *
 *   npx tsx --conditions=react-server scripts/stale-beats-cleanup.ts            # list them
 *   npx tsx --conditions=react-server scripts/stale-beats-cleanup.ts --commit   # remove them
 *
 * Runs on every production deploy and removes only such chapters; each
 * affected storyline's article is rewritten. Chapters written by hand are
 * never touched.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { findStaleBeats, removeStaleBeats } from "@/domain/stale-beats";

async function main() {
  const stale = await findStaleBeats();
  if (!stale.length) return console.log("✓ No storyline chapters of cleared or replaced results");
  console.log(`${stale.length} storyline chapters of cleared or replaced results:`);
  for (const s of stale) console.log(`  - ${s.storyline}, ${s.year}: ${s.title} (${s.why})`);
  if (!process.argv.includes("--commit")) return console.log("Run with --commit to remove them.");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  await removeStaleBeats({ id: admin.id });
  console.log(`  removed; left: ${(await findStaleBeats()).length}`);
}

if (process.argv[1]?.endsWith("stale-beats-cleanup.ts"))
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
