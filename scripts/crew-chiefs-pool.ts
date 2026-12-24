/**
 * Take the real-life teams out of the crew chief register (the owner's rule,
 * 2026-12-24) and propose who hires whom in this universe instead.
 *
 *   npx tsx --conditions=react-server scripts/crew-chiefs-pool.ts            # say what would change
 *   npx tsx --conditions=react-server scripts/crew-chiefs-pool.ts --commit   # change
 *
 * Runs on every production deploy, but touches only rows still exactly as the
 * starter list made them, so it does its work once. The hirings are proposals:
 * the owner approves them on the Crew Chiefs page.
 */
import "dotenv/config";
import { dropRealLifeTeams } from "@/domain/crew-chiefs";
import { db } from "@/lib/db";

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("Needs an administrator (npm run db:seed).");
  const commit = process.argv.includes("--commit");
  const n = await dropRealLifeTeams({ id: admin.id }, commit);
  if (!n) return console.log("✓ Crew chiefs: no real-life teams in the register");
  const proposed = await db.crewChiefTenure.count({ where: { hired: true, status: "PROPOSED" } });
  console.log(commit ? `✓ Crew chiefs: ${n} real-life teams taken out, ${proposed} hirings proposed` : `Would take out ${n} real-life teams (run with --commit).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
