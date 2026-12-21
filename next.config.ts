import type { NextConfig } from "next";

/**
 * Cloudflare build only (scripts/cf-build.mjs sets CF_WORKER_BUILD): the
 * Prisma client generated for Cloudflare makes Next trace the whole
 * node_modules folder, and OpenNext then bundles every WebAssembly file it
 * finds there (other databases' engines, an embedded Postgres…), far past the
 * Workers size limit. None of these build and test tools run in the site.
 */
const CLOUDFLARE_TRACE_EXCLUDES = [
  "prisma", "@prisma/dev", "@prisma/engines", "@prisma/fetch-engine", "@prisma/studio-core", "@electric-sql",
  "wrangler", "miniflare", "workerd", "@cloudflare", "cloudflare", "@opennextjs", "@aws-sdk", "@smithy",
  "playwright", "playwright-core", "@playwright", "typescript", "@typescript", "tsx", "vitest", "@vitest", "vite",
  "@rolldown", "rolldown", "esbuild", "@esbuild", "@tailwindcss", "tailwindcss", "lightningcss", "effect", "fast-check",
].map((p) => `node_modules/${p}/**`).concat(
  // Parts of Next the site does not use (OG image generation, request interception in tests, source maps).
  ["@vercel/og", "@mswjs", "source-map08"].map((p) => `node_modules/next/dist/compiled/${p}/**`),
);

const nextConfig: NextConfig = {
  ...(process.env.CF_WORKER_BUILD ? { outputFileTracingExcludes: { "*": CLOUDFLARE_TRACE_EXCLUDES } } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  // Don't let `next dev` write AGENTS.md files into the repository.
  agentRules: false,
  // Historical data imports upload whole seasons as CSV/JSON files.
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "25mb" } },
};

export default nextConfig;
