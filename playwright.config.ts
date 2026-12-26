import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.HISAAB_TEST_PORT || 3100);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("HISAAB_TEST_PORT must be a valid local port.");
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 40_000,
  expect: { timeout: 10_000 },
  use: { ...devices["Desktop Chrome"], baseURL, channel: process.env.PLAYWRIGHT_CHANNEL, trace: "retain-on-failure" },
  webServer: {
    command: `pnpm dev --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    timeout: 120_000,
    env: { AI_MODE: "mock", DATABASE_URL: "", HISAAB_DATA_DIR: "memory://", HISAAB_DIST_DIR: ".next-e2e", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
