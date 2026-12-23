import { defineConfig } from "@playwright/test";

/** E2E against the built app (vite preview), demo mode only. Run: npm run e2e */
const PORT = 4180;
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: "off",
    // The cloud container ships its own Chromium; elsewhere Playwright's default is used.
    // UTF-8, or downloads with Hebrew names are saved as "download".
    launchOptions: { env: { ...(process.env as Record<string, string>), LC_ALL: "C.UTF-8" }, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) },
    serviceWorkers: "block",
  },
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false, // always test the fresh build
    timeout: 60_000,
  },
});
