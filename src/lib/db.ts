import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { cloudflareContext } from "@/lib/cloudflare";

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env and configure it.");
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

type Client = ReturnType<typeof createClient>;
const globalForPrisma = globalThis as unknown as { prisma?: Client };

/**
 * On Cloudflare Workers a database socket belongs to the request that opened
 * it, and another request that touches it hangs. So there the client lives
 * for one request (keyed on the request's execution context); everywhere else
 * (Node: dev server, scripts, tests) one client serves the whole process.
 */
const perRequest = new WeakMap<object, Client>();

function workerRequest(): object | null {
  return cloudflareContext()?.ctx ?? null;
}

function client(): Client {
  const req = workerRequest();
  if (req) {
    let c = perRequest.get(req);
    if (!c) perRequest.set(req, (c = createClient()));
    return c;
  }
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createClient();
  return globalForPrisma.prisma;
}

/**
 * The Prisma client. Created on first use, not at import, so a build without
 * DATABASE_URL (CI, hosting) can load every module; a query without it still
 * fails clearly.
 */
export const db: Client = new Proxy({} as Client, {
  get(_t, prop) {
    const c = client();
    const v = Reflect.get(c, prop, c);
    return typeof v === "function" ? v.bind(c) : v;
  },
});

export type Db = Client;
/** The client available inside an interactive transaction. */
export type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];
