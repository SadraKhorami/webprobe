import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "apps/**/*.test.ts",
      "packages/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: [
        "packages/contracts/src/run.ts",
        "packages/core/src/**/*.ts",
        "packages/execution/src/**/*.ts",
        "packages/browser/src/matcher.ts",
        "packages/browser/src/egress-proxy.ts",
      ],
      exclude: ["packages/*/src/index.ts", "packages/**/*.test.ts"],
      // Browser orchestration is exercised by Playwright golden tests; PostgreSQL
      // and BullMQ adapters are exercised by the service-backed CI integration suite.
      thresholds: { lines: 50, functions: 60, branches: 40, statements: 50 },
    },
    testTimeout: 20_000,
  },
});
