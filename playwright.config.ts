import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run against a dev server connected to a THROWAWAY database
 * (they create records). See README → "End-to-end tests".
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "off",
  },
});
