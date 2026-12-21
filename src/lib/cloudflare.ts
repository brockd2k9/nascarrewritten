/**
 * The current request's Cloudflare context when running on Cloudflare
 * Workers (built with @opennextjs/cloudflare), otherwise null.
 *
 * Read from the global the adapter's Worker entry defines (backed by
 * AsyncLocalStorage, so it is per request) instead of importing
 * `getCloudflareContext` from the adapter: importing the adapter into app code
 * makes Next's file tracing pull the whole of node_modules into the Worker,
 * far past Cloudflare's size limit.
 */
export interface CloudflareRequestContext {
  env: Record<string, unknown>;
  ctx: object;
}

const CONTEXT = Symbol.for("__cloudflare-context__");

export function cloudflareContext(): CloudflareRequestContext | null {
  if (typeof navigator === "undefined" || navigator.userAgent !== "Cloudflare-Workers") return null;
  return ((globalThis as Record<symbol, unknown>)[CONTEXT] as CloudflareRequestContext | undefined) ?? null;
}
