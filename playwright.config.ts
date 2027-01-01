import { defineConfig } from "@playwright/test";

const port = 4173;
const executablePath = process.env.STUDIO_CHROMIUM || undefined;
export default defineConfig({
  testDir: "./e2e",
  outputDir: "test-results/playwright",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: "chromium",
    trace: "retain-on-failure",
    launchOptions: executablePath ? { executablePath, args:["--no-sandbox","--disable-dev-shm-usage"] } : undefined,
  },
  webServer: { command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`, reuseExistingServer: !process.env.CI, timeout: 30_000 }
});
