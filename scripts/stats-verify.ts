/**
 * Recompute every statistic in memory and compare with the stored derived
 * tables. Read-only. Exit code 1 when anything differs.
 *   npm run stats:verify            (summary + first 50 discrepancies)
 *   npm run stats:verify -- --all   (every discrepancy)
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import { verifyStats } from "../src/stats/db";

async function main() {
  const r = await verifyStats(db);
  console.log(`Engine version ${r.engineVersion}; input checksum ${r.inputChecksum.slice(0, 12)}…`);
  if (!r.lastRun) console.log("No successful rebuild has been recorded. Run: npm run stats:rebuild");
  else {
    console.log(`Last rebuild: ${r.lastRun.at.toISOString()} (${r.lastRun.trigger}), engine ${r.lastRun.engineVersion}`);
    if (r.staleVersion) console.log("The stored statistics were built by a different engine version.");
    if (r.lastRun.checksum !== r.inputChecksum) console.log("The canonical data has changed since the last rebuild.");
  }
  for (const [table, c] of Object.entries(r.counts)) console.log(`  ${table.padEnd(16)} stored ${String(c.stored).padStart(6)}  expected ${String(c.expected).padStart(6)}`);
  const limit = process.argv.includes("--all") ? Infinity : 50;
  for (const d of r.discrepancies.slice(0, limit)) {
    console.log(`✗ ${d.table} ${d.key}: ${d.kind}`);
    for (const f of d.fields ?? []) console.log(`    ${f.field}: stored ${JSON.stringify(f.stored)} ≠ expected ${JSON.stringify(f.expected)}`);
  }
  if (r.discrepancies.length > limit) console.log(`…and ${r.discrepancies.length - limit} more (use --all).`);
  console.log(r.ok ? "✓ Stored statistics match a fresh calculation." : `✗ ${r.discrepancies.length} discrepancies.`);
  if (!r.ok) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  })
  .finally(() => db.$disconnect());
