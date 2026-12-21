/**
 * Simulation worker: processes queued simulations outside the web server.
 *   npm run sim:worker            (keep polling; Ctrl-C to stop)
 *   npm run sim:worker -- --once  (drain the queue once and exit)
 *
 * Jobs are claimed with SELECT … FOR UPDATE SKIP LOCKED, so several workers
 * (and the web server's own after-response processing) never run the same
 * job twice. Stalled jobs (no heartbeat) are marked failed first, so they can be retried.
 * Writes only simulation tables; never the archive or the statistics.
 */
import "dotenv/config";
import { drainQueue, recoverStaleJobs, WORKER_ID } from "../src/domain/simulation";
import { db } from "../src/lib/db";

const once = process.argv.includes("--once");
let stopping = false;
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

async function main() {
  console.log(`Simulation worker ${WORKER_ID}${once ? " (once)" : ""}`);
  do {
    const recovered = await recoverStaleJobs();
    if (recovered) console.log(`Marked ${recovered} stalled job(s) failed (retry them from the run page).`);
    const done = await drainQueue(25);
    if (done) console.log(`Processed ${done} job(s).`);
    if (once) break;
    await new Promise((r) => setTimeout(r, 3000));
  } while (!stopping);
  await db.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
