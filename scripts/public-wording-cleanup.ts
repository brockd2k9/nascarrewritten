/**
 * Remove simulation wording ("simulated", "(simulated)") from everything the
 * public site shows: published articles, storylines and their chapters, and
 * race reasons. Requested by the administrator on December 28, 2026:
 * "Saying simulated removes peoples suspense of reality."
 *
 *   npx tsx --conditions=react-server scripts/public-wording-cleanup.ts            # list what would change
 *   npx tsx --conditions=react-server scripts/public-wording-cleanup.ts --commit   # change it
 *
 * Runs on every production deploy and changes only text that still has the
 * wording. A published article gets a new published revision; the old text
 * stays in the article's history (Admin → Recaps, Bios & Articles).
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { removePublicSimulationWording, surveyPublicWording } from "@/domain/public-wording";

async function main() {
  const commit = process.argv.includes("--commit");
  const s = await surveyPublicWording();
  const total = s.articles.length + s.drafts + s.storylines + s.beats + s.races + s.cautions;
  if (!total) return console.log("✓ No simulation wording on the public site");
  console.log(`Simulation wording in ${s.articles.length} published articles, ${s.drafts} drafts, ${s.storylines} storylines, ${s.beats} storyline chapters, ${s.races} race reasons, ${s.cautions} caution reasons`);
  for (const a of s.articles) console.log(`  - ${a.title}`);
  if (!commit) return console.log("Run with --commit to remove it.");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  await removePublicSimulationWording({ id: admin.id });
  const left = await surveyPublicWording();
  console.log(`  removed; left: ${left.articles.length + left.drafts + left.storylines + left.beats + left.races + left.cautions}`);
}

if (process.argv[1]?.endsWith("public-wording-cleanup.ts"))
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
