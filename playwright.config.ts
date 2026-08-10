import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 30_000,
  use: { baseURL: "http://127.0.0.1:3199", trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev:fixture",
    url: "http://127.0.0.1:3199/health",
    reuseExistingServer: true,
  },
});
