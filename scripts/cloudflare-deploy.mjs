/**
 * Build (and deploy) the site to Cloudflare Workers. Runnable from any
 * machine with wrangler logged in, and from Cloudflare Workers Builds with
 * either deploy command:
 *
 *   npm run deploy               # database steps, build, deploy
 *   npx wrangler deploy          # the same: wrangler.jsonc's build.command
 *                                # runs this script with --no-deploy first
 *   npm run cf:build             # database steps skipped, build only
 *   npm run cf:preview           # build only, then run it locally (wrangler dev)
 *   node scripts/cloudflare-deploy.mjs --no-deploy   # database steps and build, no deploy
 *
 * With DATABASE_URL set (a Cloudflare *build* variable), it first prepares
 * the hosted database: migrations, the structural seed (universe clock,
 * premier series, first administrator from ADMIN_EMAIL / ADMIN_PASSWORD) and
 * scripts/archive-bootstrap.ts, which loads the approved archive only where
 * it is absent. Without DATABASE_URL those steps are skipped with a warning.
 */
import { execFileSync } from "node:child_process";

// wrangler deploy / dev run build.command (this script, --no-deploy) before
// they start. When this script has already built and is the one calling
// wrangler, that second build is skipped.
if (process.env.NASCAR_CF_BUILT === "1") {
  console.log("Cloudflare build already done by scripts/cloudflare-deploy.mjs; skipping.");
  process.exit(0);
}

const preview = process.argv.includes("--preview");
const buildOnly = preview || process.argv.includes("--build-only");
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

process.env.NASCAR_CF_BUILT = "1"; // for the wrangler started below
if (deploy) {
  console.log("\n=== Deploy ===");
  sh("npx", "opennextjs-cloudflare", "deploy");
} else if (preview) {
  sh("npx", "wrangler", "dev");
}
