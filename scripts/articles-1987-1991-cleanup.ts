/**
 * Delete every 1987–1991 article, after backing each one up (ContentBackup).
 * Requested by the administrator on December 26, 2026.
 *
 *   npx tsx --conditions=react-server scripts/articles-1987-1991-cleanup.ts            # list what would go, and what is ambiguous
 *   npx tsx --conditions=react-server scripts/articles-1987-1991-cleanup.ts --commit   # back up and delete
 *
 * Runs once on deploy: it is skipped when its change set exists. Only
 * articles go; ambiguous ones (no dateline and nothing to date them by, or a
 * dateline that disagrees with their season or race) are listed and kept.
 * Restore from Admin → Recaps, Bios & Articles → Article backups.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { deleteArticlesInYears, surveyArticles } from "@/domain/article-cleanup";

const FROM = 1987;
const TO = 1991;
const SUMMARY = `Deleted the ${FROM}–${TO} articles (backed up)`;
const commit = process.argv.includes("--commit");

async function main() {
  if (await db.changeSet.findFirst({ where: { summary: SUMMARY }, select: { id: true } })) {
    const left = await surveyArticles(db, FROM, TO);
    return console.log(`✓ ${FROM}–${TO} articles already deleted (${left.toDelete.length} have appeared since; none deleted automatically)`);
  }
  const s = await surveyArticles(db, FROM, TO);
  const byYear = new Map<number, number>();
  for (const a of s.toDelete) byYear.set(a.year, (byYear.get(a.year) ?? 0) + 1);
  console.log(`${s.toDelete.length} articles of ${FROM}–${TO} (${s.toDelete.filter((a) => a.published).length} published): ${[...byYear].sort().map(([y, n]) => `${y}: ${n}`).join(", ") || "none"}`);
  for (const a of s.toDelete) console.log(`  - [${a.year}] ${a.title} (${a.basis})`);
  if (s.ambiguous.length) {
    console.log(`${s.ambiguous.length} ambiguous articles kept:`);
    for (const a of s.ambiguous) console.log(`  ? ${a.title}: ${a.reason}`);
  }
  if (!commit) return console.log("Run with --commit to back up and delete them.");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  // Recorded even when there is nothing to delete, so later articles are never removed automatically.
  const r = await deleteArticlesInYears({ id: admin.id }, FROM, TO, { summary: SUMMARY });
  console.log(`Deleted ${r.deleted.length} articles; backups in batch ${r.batch}. ${r.ambiguous.length} ambiguous kept. Remaining ${FROM}–${TO} articles: ${(await surveyArticles(db, FROM, TO)).toDelete.length}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
