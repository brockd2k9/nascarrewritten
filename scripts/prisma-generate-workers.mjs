/**
 * Generate the Prisma client for the Cloudflare Workers runtime.
 *
 * Workers cannot compile WebAssembly at run time, so the client the Worker
 * bundles must load Prisma's query compiler as a pre-compiled module
 * (runtime "workerd"). Node (dev server, scripts, tests) needs the default
 * runtime. The schema keeps the Node setting; this writes a temporary copy
 * with runtime = "workerd" next to it and generates from that, into the same
 * output folder. Run `npx prisma generate` afterwards to restore the Node
 * client (scripts/cloudflare-deploy.mjs does).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const source = "prisma/schema.prisma";
const temp = "prisma/.schema.workers.prisma";
const schema = readFileSync(source, "utf8");
const marker = /generator client \{\n  provider = "prisma-client"\n/;
if (!marker.test(schema)) throw new Error(`${source}: generator block not in the expected form`);
writeFileSync(temp, schema.replace(marker, (m) => `${m}  runtime  = "workerd"\n`));
try {
  execFileSync("npx", ["prisma", "generate", "--schema", temp], { stdio: "inherit" });
} finally {
  rmSync(temp, { force: true });
}
