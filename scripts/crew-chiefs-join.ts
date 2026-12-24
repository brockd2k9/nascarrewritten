/**
 * Join the crew chief rows of the first starter list into one per job, with
 * the full years of the present list (the owner's request, 2026-12-24).
 *
 *   npx tsx --conditions=react-server scripts/crew-chiefs-join.ts            # say what would change
 *   npx tsx --conditions=react-server scripts/crew-chiefs-join.ts --commit   # change
 *
 * Then keep only where each crew chief comes into the sport, without a
 * real-life end: what he does after that is up to this universe.
 *
 * Runs on every production deploy, but touches only rows still exactly as the
 * starter list made them, so it does its work once. Nothing is approved that
 * the owner had not approved.
 */
import "dotenv/config";
import { joinFirstListRows, keepOnlyEntries } from "@/domain/crew-chiefs";
import { db } from "@/lib/db";
import firstList from "./crew-chiefs-first-list.json";

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  const commit = process.argv.includes("--commit");
  const { jobs, removed } = await joinFirstListRows({ id: admin.id }, new Set(firstList), commit);
  const entries = await keepOnlyEntries({ id: admin.id }, commit);
  if (!jobs && !removed && !entries.opened && !entries.removed) return console.log("✓ Crew chief rows: nothing to change");
  console.log(`${commit ? "✓" : "Would change (run with --commit):"} crew chief rows: ${jobs} joined, ${removed} extra parts removed, ${entries.opened} real-life ends taken off, ${entries.removed} later real-life jobs removed`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
