/**
 * Prepare a hosted database before a deploy (used by the Vercel and
 * Cloudflare builds; safe to run on every deploy):
 *
 *   1. prisma migrate deploy
 *   2. the structural seed: universe clock, premier series, and the first
 *      administrator from ADMIN_EMAIL / ADMIN_PASSWORD if none exists
 *   3. scripts/archive-bootstrap.ts: the approved archive, loaded from the
 *      committed files only where it is absent (approves, publishes and
 *      locks nothing)
 *
 * Uses DATABASE_URL_UNPOOLED when set (Neon's direct connection, which
 * migrations need), else DATABASE_URL. Without either it does nothing.
 *
 *   node scripts/prepare-database.mjs
 */
import { execFileSync } from "node:child_process";

export function prepareDatabase() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.warn("\n! No DATABASE_URL for the build: database steps skipped (see README, Hosting).");
    return false;
  }
  const env = { ...process.env, DATABASE_URL: url };
  const sh = (...args) => execFileSync("npx", args, { stdio: "inherit", env });
  console.log("\n=== Database: migrations, seed, archive ===");
  sh("prisma", "generate"); // the Node client, whatever a previous build left
  sh("prisma", "migrate", "deploy");
  sh("prisma", "db", "seed");
  sh("tsx", "--conditions=react-server", "scripts/archive-bootstrap.ts");
  return true;
}

if (process.argv[1]?.endsWith("prepare-database.mjs")) prepareDatabase();
