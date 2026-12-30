import { defineConfig, devices } from "@playwright/test";

/** Uses the Chrome on this computer. Needs both dev servers, or SITE for one that is online. */
export default defineConfig({
  testDir: "browser",
  testMatch: "*.journey.ts",
  timeout: 60_000,
  fullyParallel: true,
  reporter: "list",
  use: {
    channel: "chrome",
    actionTimeout: 8_000,
    baseURL: process.env.SITE ?? "http://localhost:5173",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "phone", use: devices["Pixel 7"] },
    // The narrowest phones, and what a zoomed-in page comes down to.
    { name: "small-phone", use: { ...devices["Pixel 7"], viewport: { width: 320, height: 640 } } },
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
});
