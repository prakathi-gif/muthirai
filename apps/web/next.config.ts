import type { NextConfig } from "next";

const config: NextConfig = {
  // Do not let Next.js write its own AGENTS.md. This project uses CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
