import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for the main ATLAS flows (see e2e/README.md).
 *
 *   E2E_BASE_URL   site under test (default http://localhost:3000)
 *   E2E_EMAIL / E2E_PASSWORD               an admin or researcher account; without them the
 *                                          signed-in tests are skipped
 *   E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD optional viewer account for the access-control test
 *   E2E_CHANNEL    optional installed browser, e.g. "msedge" or "chrome" (skips the Chromium download)
 *
 * Test files end in .e2e.ts so Vitest (which picks up *.test.ts / *.spec.ts) never runs them.
 */
const AUTH_FILE = "e2e/.auth/user.json";
const browser = { ...devices["Desktop Chrome"], ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}) };

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, use: browser },
    { name: "public", testMatch: /public\.e2e\.ts/, use: browser },
    {
      name: "signed-in",
      testMatch: /(workspace|forecast|roles)\.e2e\.ts/,
      dependencies: ["setup"],
      use: { ...browser, storageState: AUTH_FILE },
    },
  ],
});
