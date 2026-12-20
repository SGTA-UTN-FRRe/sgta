import { defineConfig, devices } from "@playwright/test";
import baseConfig from "./playwright.config";

// Workers inherit this ID, so one run's evidence stays together after a worker restart.
process.env.UI_REVIEW_RUN_ID ??= `review-${Date.now()}`;

export default defineConfig({
  ...baseConfig,
  testDir: "./tests/screenshots",
  testMatch: "**/*.screenshot.ts",
  retries: 0,
  outputDir: "test-results/screenshots-run",
  reporter: [["list"]],
  webServer: {
    ...baseConfig.webServer,
    command: "corepack pnpm exec tsx tests/screenshots/web-server.ts",
  },
  projects: ["review", "readme"].map((name) => ({
    name,
    testMatch: `**/${name}.screenshot.ts`,
    ...(name === "review" && { timeout: 120_000 }),
    use: {
      ...devices["Desktop Chrome"],
      colorScheme: "light",
      reducedMotion: "reduce",
    },
  })),
});
