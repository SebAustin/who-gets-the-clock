import { defineConfig, devices } from "@playwright/test";

/** Uses the Chrome on this computer. Needs both dev servers, or SITE for one that is online. */
export default defineConfig({
  testDir: "browser",
  testMatch: "*.journey.ts",
  timeout: 45_000,
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    channel: "chrome",
    baseURL: process.env.SITE ?? "http://localhost:5173",
    screenshot: "only-on-failure",
  },
});
