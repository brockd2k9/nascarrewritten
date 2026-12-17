import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Don't let `next dev` write AGENTS.md files into the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
