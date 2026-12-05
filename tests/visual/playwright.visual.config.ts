import { defineConfig, devices } from "@playwright/test";

// Standalone config: no web server, just Chromium rasterising SVG strings.
export default defineConfig({
  testDir: ".",
  testMatch: "visual.spec.ts",
  fullyParallel: true,
  reporter: [["list"]],
  outputDir: "./out/test-results",
  use: { ...devices["Desktop Chrome"], deviceScaleFactor: 1 },
});
