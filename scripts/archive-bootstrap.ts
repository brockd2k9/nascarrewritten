/**
 * Fill an EMPTY hosted database with the archive as it stands, from the
 * committed, approved files, through the same audited scripts that entered
 * it the first time. Each step runs only if its content is absent, so this is
 * safe on every deploy and never touches existing data:
 *
 *   1. the approved 1949 season    (scripts/canon-1949-enter.ts --commit)
 *   2. the approved 1949 storylines (scripts/canon-1949-storylines.ts --commit)
 *   3. the unpublished 1949 drafts  (scripts/canon-1949-editorial.ts --commit)
 *   4. the 1949–1986 schedules      (scripts/schedules-enter.ts --commit)
 *      and the 1987–1991 expansion (scripts/expansion-1987-1991-enter.ts --commit)
 *   5. once: back up and delete the 1987–1991 articles, as the administrator
 *      asked on December 26, 2026 (scripts/articles-1987-1991-cleanup.ts --commit)
 *   6. once: clear the simulated 1989 Cup season and put Darrell Waltrip back in
 *      the Hendrick No. 17, as the administrator asked on December 27, 2026
 *      (scripts/fix-1989-waltrip.ts --commit)
 *   7. the real-life reference figures for /compare/real-life, imported and
 *      approved once, as the administrator asked on December 27, 2026
 *      (scripts/real-life-enter.ts --commit): a reference only, never results
 *   8. no simulation wording on the public site: published articles, storylines
 *      and race reasons that still say "simulated" are reworded, as the
 *      administrator asked on December 28, 2026 (scripts/public-wording-cleanup.ts --commit)
 *   9. storyline chapters of simulations later cleared or replaced are removed,
 *      as the administrator asked on December 28, 2026 (scripts/stale-beats-cleanup.ts --commit)
 *
 * If an administrator has deleted the 1949 season, it stays deleted:
 * steps 1–3 do not run, and step 4 enters only its schedule.
 *
 * It approves, publishes and locks nothing: 1949 stays unlocked and the drafts
 * stay drafts, exactly as in the archive they reproduce. Needs an
 * administrator (prisma db seed with ADMIN_EMAIL / ADMIN_PASSWORD) to act as.
 *
 *   npx tsx --conditions=react-server scripts/archive-bootstrap.ts
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { db } from "@/lib/db";

function run(script: string, ...args: string[]) {
  execFileSync("npx", ["tsx", "--conditions=react-server", script, ...args], { stdio: "inherit" });
}

async function main() {
  const admin = await db.adminUser.count({ where: { role: "ADMIN", isActive: true } });
  if (!admin) {
    console.warn("! No administrator yet (set ADMIN_EMAIL and ADMIN_PASSWORD for the seed). Archive content not loaded.");
    return;
  }
  await approved1949();
  run("scripts/series-names-enter.ts", "--commit");
  run("scripts/points-systems-enter.ts", "--commit");
  run("scripts/schedules-enter.ts", "--commit");
  run("scripts/expansion-1987-1991-enter.ts", "--commit");
  run("scripts/articles-1987-1991-cleanup.ts", "--commit");
  run("scripts/fix-1989-waltrip.ts", "--commit");
  run("scripts/crew-chiefs-pool.ts", "--commit");
  run("scripts/ratings-enter.ts", "--commit");
  run("scripts/eras-enter.ts", "--commit");
  run("scripts/sim-intervals-enter.ts", "--commit");
  run("scripts/sim-tension-recalc.ts", "--commit");
  run("scripts/sim-points-enter.ts", "--commit");
  run("scripts/real-life-enter.ts", "--commit");
  run("scripts/stale-beats-cleanup.ts", "--commit");
  run("scripts/public-wording-cleanup.ts", "--commit");
}

async function approved1949() {
  const deleted = (await db.changeRecord.count({ where: { entityType: "Season", operation: "DELETE", before: { path: ["year"], equals: 1949 } } })) > 0;
  if (deleted) {
    console.log("✓ The approved 1949 season was deleted by an administrator; not loading it again");
    return;
  }

  if ((await db.season.count({ where: { year: 1949, series: { isPremier: true } } })) === 0) {
    console.log("→ Entering the approved 1949 season");
    run("scripts/canon-1949-enter.ts", "--commit");
  } else console.log("✓ 1949 season present");

  if ((await db.storyline.count({ where: { startYear: 1949 } })) === 0) {
    console.log("→ Entering the approved 1949 storylines");
    run("scripts/canon-1949-storylines.ts", "--commit");
  } else console.log("✓ 1949 storylines present");

  if ((await db.contentDocument.count()) === 0) {
    console.log("→ Loading the unpublished 1949 drafts");
    run("scripts/canon-1949-editorial.ts", "--commit");
  } else console.log("✓ Editorial documents present");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
