/**
 * Cloudflare Workers build (OpenNext). Used by `npm run cf:build` and by
 * wrangler's build step (wrangler.jsonc → build.command), so `wrangler deploy`
 * on Cloudflare Workers Builds produces a working worker.
 *
 * Cloudflare's runtime refuses to compile WebAssembly at run time, which is
 * how Prisma's Node client loads its query engine. So the build generates the
 * client for the "workerd" runtime (engine imported as a Wasm module) from a
 * copy of the schema, builds the worker, and then regenerates the Node client
 * so local development and the test suites keep working.
 *
 * Needs no database: DATABASE_URL may be unset at build time.
 */
import { execSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const SCHEMA = "prisma/schema.prisma";
const CF_SCHEMA = "prisma/schema.cloudflare.prisma"; // same folder: the generator output path stays the same

const run = (cmd) => execSync(cmd, { stdio: "inherit" });

const source = readFileSync(SCHEMA, "utf8");
const generator = /generator client \{([^}]*)\}/;
if (!generator.test(source)) throw new Error(`No "generator client" block in ${SCHEMA}`);
const cf = source.replace(generator, (_m, body) => `generator client {${body.replace(/\n\s*runtime\s*=.*\n/, "\n")}  runtime = "workerd"\n}`);

writeFileSync(CF_SCHEMA, cf);
try {
  run(`npx prisma generate --schema ${CF_SCHEMA}`);
  // CF_WORKER_BUILD trims Next's file tracing for the worker (see next.config.ts).
  execSync("npx opennextjs-cloudflare build", { stdio: "inherit", env: { ...process.env, CF_WORKER_BUILD: "1" } });
} finally {
  rmSync(CF_SCHEMA, { force: true });
  // Restore the Node client for local use (skipped on Cloudflare's build machines, where it is not needed).
  if (!process.env.WORKERS_CI) run(`npx prisma generate --schema ${SCHEMA}`);
}
