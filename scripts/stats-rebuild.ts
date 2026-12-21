/**
 * Recalculate every derived statistic from the canonical race data, in one
 * transaction (all or nothing).
 *   npm run stats:rebuild
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import { REBUILD_TX_OPTIONS, rebuildStats } from "../src/stats/db";

async function main() {
  const summary = await db.$transaction((tx) => rebuildStats(tx, "manual: npm run stats:rebuild", { full: true }), REBUILD_TX_OPTIONS);
  console.log(
    `Statistics rebuilt in ${summary.ms} ms: ${summary.races} races, ${summary.entries} entries → ` +
      `${summary.statLines} stat lines, ${summary.standings} standings rows, ${summary.records} record entries.`,
  );
}

main()
  .catch(async (e) => {
    console.error("Rebuild failed; nothing was changed.\n", e);
    await db.statsRun
      .create({ data: { status: "FAILED", trigger: "manual: npm run stats:rebuild", engineVersion: "n/a", error: String(e).slice(0, 2000), finishedAt: new Date() } })
      .catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
