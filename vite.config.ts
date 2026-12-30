import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { withPolicy } from "./tools/contentSecurityPolicy";

/** Only in builds: the development server needs inline scripts to refresh the page. */
function addSecurityPolicy(): Plugin {
  let convexUrl: string | undefined;
  return {
    name: "content-security-policy",
    apply: "build",
    configResolved: ({ mode, envDir }) => {
      convexUrl = loadEnv(mode, envDir || process.cwd()).VITE_CONVEX_URL;
    },
    transformIndexHtml: (html) => withPolicy(html, convexUrl),
  };
}

export default defineConfig({
  plugins: [react(), addSecurityPolicy()],
  // Lets Sentry show our real code. It is public on GitHub anyway.
  build: { sourcemap: true },
  test: {
    include: ["{convex,tools}/**/*.test.ts", "src/**/*.test.{ts,tsx}"],
    // Generous, because a busy computer can be ten times slower.
    testTimeout: 15_000,
    environment: "edge-runtime",
    server: { deps: { inline: ["convex-test", /@convex-dev/] } },
    coverage: {
      include: ["{convex,tools}/**/*.ts", "src/**/*.{ts,tsx}"],
      exclude: ["convex/_generated/**", "**/*.test.{ts,tsx}", "**/*.d.ts", "**/*.helpers.ts", "src/testing/**", "src/main.tsx", "convex/convex.config.ts"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
    },
  },
});
