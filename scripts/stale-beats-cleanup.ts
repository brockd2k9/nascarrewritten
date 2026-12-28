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
import { findSeriesTitles, findStaleBeats, removeStaleBeats } from "@/domain/stale-beats";

async function main() {
  const stale = await findStaleBeats();
  const titles = await findSeriesTitles();
  if (!stale.length && !titles.length) return console.log("✓ No storyline chapters of cleared or replaced results, none to title for their series");
  console.log(`${stale.length} storyline chapters of cleared or replaced results:`);
  for (const s of stale) console.log(`  - ${s.storyline}, ${s.year}: ${s.title} (${s.why})`);
  console.log(`${titles.length} Grand National chapters to title for their series:`);
  for (const t of titles) console.log(`  - ${t.from} → ${t.to}`);
  if (!process.argv.includes("--commit")) return console.log("Run with --commit to change them.");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  const r = await removeStaleBeats({ id: admin.id });
  console.log(`  removed ${r.removed.length}, titled ${r.retitled.length}; left: ${(await findStaleBeats()).length} + ${(await findSeriesTitles()).length}`);
}

if (process.argv[1]?.endsWith("stale-beats-cleanup.ts"))
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
