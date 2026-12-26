import type { NextConfig } from "next";

const config: NextConfig = {
  distDir: process.env.HISAAB_DIST_DIR || ".next",
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: { "/api/**/*": ["./db/**/*.sql"], "/api/voice": ["./public/samples/sharma-order.wav"] },
  outputFileTracingExcludes: { "/*": ["./.env", "./.env.*", "./.hisaab-data/**", "./.hisaab-evals/**", "./test-results/**", "./.next-e2e/**"] },
};

export default config;
