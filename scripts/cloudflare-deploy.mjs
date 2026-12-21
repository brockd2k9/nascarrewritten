/**
 * Build (and deploy) the site to Cloudflare Workers. Used as the deploy
 * command in Cloudflare Workers Builds (`npm run deploy`), and runnable from
 * any machine with wrangler logged in.
 *
 *   npm run deploy               # database steps, build, deploy
 *   npm run cf:build             # database steps skipped, build only
 *   node scripts/cloudflare-deploy.mjs --no-deploy   # database steps and build, no deploy
 *
 * With DATABASE_URL set (a Cloudflare *build* variable), it first prepares
 * the hosted database: migrations, the structural seed (universe clock,
 * premier series, first administrator from ADMIN_EMAIL / ADMIN_PASSWORD) and
 * scripts/archive-bootstrap.ts, which loads the approved archive only where
 * it is absent. Without DATABASE_URL those steps are skipped with a warning.
 */
import { execFileSync } from "node:child_process";

const buildOnly = process.argv.includes("--build-only");
const deploy = !buildOnly && !process.argv.includes("--no-deploy");
const sh = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
process.env.NEXT_BUILD_TARGET = "cloudflare"; // next.config.ts: tracing for the Worker

if (!buildOnly) {
  if (process.env.DATABASE_URL) {
    console.log("\n=== Database: migrations, seed, archive ===");
    sh("npx", "prisma", "generate"); // the Node client, whatever a previous build left
    sh("npx", "prisma", "migrate", "deploy");
    sh("npx", "prisma", "db", "seed");
    sh("npx", "tsx", "--conditions=react-server", "scripts/archive-bootstrap.ts");
  } else {
    console.warn("\n! DATABASE_URL is not set for the build: database steps skipped (see README, Hosting on Cloudflare).");
  }
}

console.log("\n=== Build for Cloudflare Workers ===");
sh("node", "scripts/prisma-generate-workers.mjs");
try {
  sh("npx", "opennextjs-cloudflare", "build");
} finally {
  // Put the Node client back for local use (dev server, scripts, tests).
  sh("npx", "prisma", "generate");
}

if (deploy) {
  console.log("\n=== Deploy ===");
  sh("npx", "opennextjs-cloudflare", "deploy");
}
