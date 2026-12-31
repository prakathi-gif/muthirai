import type { NextConfig } from "next";

const config: NextConfig = {
  // Do not let Next.js generate extra files in this folder.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
