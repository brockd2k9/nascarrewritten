/**
 * Vercel build (`vercel-build` in package.json, which Vercel runs instead of
 * `build`). Production deploys prepare the database first
 * (scripts/prepare-database.mjs); preview deploys never touch it, so a branch
 * cannot migrate or fill the live database. Then `next build`.
 */
import { execFileSync } from "node:child_process";
import { prepareDatabase } from "./prepare-database.mjs";

if (process.env.VERCEL_ENV === "production") prepareDatabase();
else console.log(`\nVercel environment "${process.env.VERCEL_ENV ?? "none"}": database steps skipped (production deploys only).`);

execFileSync("npx", ["next", "build"], { stdio: "inherit" });
