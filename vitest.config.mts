import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { include: ["evals/**/*.test.ts"], env: { AI_MODE: "mock", DATABASE_URL: "", HISAAB_DATA_DIR: "memory://" }, testTimeout: 20_000, hookTimeout: 30_000 },
});
