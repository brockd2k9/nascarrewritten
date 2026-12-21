import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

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
 * On Cloudflare Workers a connection opened while handling one request cannot
 * be used by another (the next request hangs), so there the client is created
 * once per request, keyed by the request's execution context. OpenNext exposes
 * that context under this global symbol (what getCloudflareContext() reads);
 * reading it directly keeps the adapter out of Node scripts and tests.
 */
const CLOUDFLARE_CONTEXT = Symbol.for("__cloudflare-context__");
const perRequest = new WeakMap<object, Client>();

function requestContext(): object | null {
  const c = (globalThis as Record<symbol, { ctx?: object } | undefined>)[CLOUDFLARE_CONTEXT];
  return c?.ctx ?? null;
}

function client(): Client {
  const ctx = requestContext();
  if (ctx) {
    let c = perRequest.get(ctx);
    if (!c) perRequest.set(ctx, (c = createClient()));
    return c;
  }
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createClient();
  return globalForPrisma.prisma;
}

/**
 * Shared Prisma client (one instance per process, survives dev hot reloads;
 * one per request on Cloudflare Workers).
 * Created on first use, not at import, so a build without DATABASE_URL (CI,
 * hosting) can load every module; a query without it still fails clearly.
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
