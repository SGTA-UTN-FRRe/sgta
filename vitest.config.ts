import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  resolve: {
    alias: {
      "client-only": fileURLToPath(
        new URL("./node_modules/next/dist/compiled/client-only/index.js", import.meta.url),
      ),
    },
  },
  test: {
    // Budget is set once here; tests must not override it.
    testTimeout: 15_000,
    // jsdom workers and the drizzle-kit and ESLint cold starts are CPU-bound; one worker
    // per logical core oversubscribes the CPU and pushes them past their budgets.
    maxWorkers: "50%",
    environment: "jsdom",
    globals: true,
    exclude: ["tests/e2e/**/*.spec.ts", "tests/integration/**", "node_modules/**"],
    setupFiles: ["./src/test/setup.ts"],
  },
});
