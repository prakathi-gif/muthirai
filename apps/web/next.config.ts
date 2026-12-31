import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:8787";

const config: NextConfig = {
  // Do not let Next.js generate extra files in this folder.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  transpilePackages: ["@muthirai/shared"],

  // The browser only talks to this website, which passes /api on to the API.
  // One address means the login cookie works and no other site is allowed in.
  rewrites: async () => [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }],

  headers: async () => [
    {
      source: "/:path*",
      headers: [
        {
          key: "Content-Security-Policy",
          value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
        },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    },
  ],
};

export default config;
