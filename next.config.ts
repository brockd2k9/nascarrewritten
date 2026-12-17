import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Don't let `next dev` write AGENTS.md files into the repository.
  agentRules: false,
  // Historical data imports upload whole seasons as CSV/JSON files.
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "25mb" } },
};

export default nextConfig;
