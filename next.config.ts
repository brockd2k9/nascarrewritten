import type { NextConfig } from "next";

/**
 * Cloudflare build only (set by scripts/cloudflare-deploy.mjs). The Workers
 * Prisma client loads its query compiler through Turbopack's WebAssembly
 * loader, whose dynamic file pattern makes file tracing take in the whole
 * project. The compiler the Worker uses is emitted as a build chunk, so
 * Prisma's other compilers and the build, test and tooling packages (with
 * their .wasm files) are kept out of the Worker, which would otherwise exceed
 * Cloudflare's size limit.
 */
const cloudflareTracingExcludes = {
  "*": [
    "node_modules/@prisma/client/runtime/*.wasm",
    "node_modules/{typescript,prisma,effect,tsx,esbuild,wrangler,miniflare,workerd,vitest,vite,rolldown,playwright,playwright-core,tailwindcss,terser,lightningcss*}/**",
    "node_modules/@{prisma/dev,prisma/studio-core,electric-sql,esbuild,cloudflare,vitest,rolldown,playwright,opennextjs,aws-sdk,aws-crypto,smithy,babel,ast-grep,oxc-project,tailwindcss,node-minify,types}/**",
    "{docs,e2e,scripts,test-results,storage,.wrangler,.open-next}/**",
  ],
};

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Don't let `next dev` write AGENTS.md files into the repository.
  agentRules: false,
  // Historical data imports upload whole seasons as CSV/JSON files.
  ...(process.env.NEXT_BUILD_TARGET === "cloudflare" ? { outputFileTracingExcludes: cloudflareTracingExcludes } : {}),
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "25mb" } },
};

export default nextConfig;
