/**
 * Import and approve the committed real-life reference files, so that
 * /compare/real-life has real figures beside the archive's (the
 * administrator's request of December 27, 2026). The figures are a reference
 * only: they are stored apart from the archive and never change it.
 *
 *   npx tsx --conditions=react-server scripts/real-life-enter.ts            # say what would be done
 *   npx tsx --conditions=react-server scripts/real-life-enter.ts --commit   # import and approve
 *
 * Runs on every production deploy. Each file goes through the same preview
 * and approval as Admin -> Real-Life Reference Data, once: a file already
 * imported (same name or same content) and approved is left alone; one only
 * previewed is approved; one an administrator rejected stays rejected.
 * Lines whose driver was not in the archive at import are matched again on
 * each run, by name, once that driver exists (no guessing between namesakes).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { db } from "@/lib/db";
import { audited } from "@/domain/audit";
import { slugify } from "@/lib/slug";
import { approveHistoricalImport, previewHistoricalImport } from "@/historical/service";

const FILES = [
  "docs/canon/real-life/real-life-cup-1949-1992.csv",
  "docs/canon/expansion-1987-1991/real-life-gn-1987-1991.csv",
  "docs/canon/expansion-1987-1991/real-life-gn-1992.csv",
];
const NOTE = "The administrator asked for the real-life comparison to show real figures (December 27, 2026). Reference only: never canon, never results.";

async function main() {
  const commit = process.argv.includes("--commit");
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  for (const file of FILES) {
    const name = basename(file);
    const content = readFileSync(file, "utf8");
    const earlier = await db.historicalImport.findMany({ where: { OR: [{ fileName: name }, { content }] }, select: { id: true, status: true }, orderBy: { createdAt: "desc" } });
    if (earlier.some((i) => i.status === "APPROVED")) {
      console.log(`✓ ${name} already approved`);
      continue;
    }
    if (earlier.some((i) => i.status === "REJECTED")) {
      console.log(`! ${name} was rejected by an administrator: left alone`);
      continue;
    }
    const previewed = earlier.find((i) => i.status === "PREVIEWED");
    if (!commit) {
      console.log(`Would ${previewed ? "approve the preview of" : "import and approve"} ${name}`);
      continue;
    }
    const id = previewed?.id ?? (await previewHistoricalImport({ id: admin.id }, name, content)).id;
    await approveHistoricalImport({ id: admin.id }, id, NOTE);
    const lines = await db.historicalStatLine.count({ where: { importId: id, status: "APPROVED" } });
    const matched = await db.historicalStatLine.count({ where: { importId: id, status: "APPROVED", personId: { not: null } } });
    console.log(`  ${name}: ${lines} lines approved (${matched} matched to archive drivers)`);
  }
  if (!commit) {
    console.log("Run with --commit to do it.");
    return;
  }
  await rematch(admin.id);
}

/** Match approved lines that name a driver the archive now has. */
async function rematch(adminId: string) {
  const open = await db.historicalStatLine.findMany({ where: { personId: null, status: "APPROVED" } });
  if (!open.length) return;
  const [people, aliases] = await Promise.all([
    db.person.findMany({ select: { id: true, slug: true } }),
    db.personAlias.findMany({ select: { personId: true, alias: true } }),
  ]);
  const bySlug = new Map(people.map((p) => [p.slug, p.id]));
  const byAlias = new Map<string, Set<string>>();
  for (const a of aliases) byAlias.set(slugify(a.alias), (byAlias.get(slugify(a.alias)) ?? new Set()).add(a.personId));
  const found = open
    .map((l) => {
      const k = slugify(l.driverName);
      const alias = byAlias.get(k);
      return { l, personId: bySlug.get(k) ?? (alias?.size === 1 ? [...alias][0]! : null) };
    })
    .filter((x): x is { l: (typeof open)[number]; personId: string } => !!x.personId);
  if (!found.length) return;
  await audited({ id: adminId }, `Matched ${found.length} real-life reference lines to archive drivers`, async (tx, log) => {
    for (const { l, personId } of found) await tx.historicalStatLine.update({ where: { id: l.id }, data: { personId } });
    await log.updatedMany("HistoricalStatLine", found.map(({ l, personId }) => ({ before: l, after: { ...l, personId } })));
  }, { reason: "The driver was entered in the archive after the reference line was imported.", long: true });
  console.log(`  matched ${found.length} earlier unmatched lines to archive drivers`);
}

if (process.argv[1]?.endsWith("real-life-enter.ts"))
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => db.$disconnect());
