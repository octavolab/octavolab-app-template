import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  // CI: the whole run stops after 10 minutes instead of holding the job (a hang on 22 Oct 2026 ran to the job timeout).
  globalTimeout: process.env.CI ? 10 * 60_000 : 0,
  // One worker, always. The tests share the seeded customer and staff accounts, and sign-out revokes every session of
  // the user (sessionVersion + 1), so a second worker gets 401 mid-checkout and its retries then run into the login
  // rate limit. Observed in CI logs: "using 1 worker" and 24 passed on the ubuntu-24.04 image (run 39946525288),
  // "using 2 workers" and failures on ubuntu-26.04 (nightly run 51558025907).
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173", trace: "on-first-retry" },
  projects: [
    { name: "mobile-390", use: { ...devices["iPhone 12"], viewport: { width: 390, height: 844 } } },
    { name: "tablet-768", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } } },
    { name: "laptop-1024", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 } } },
    { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: process.env.CI ? undefined : { command: "pnpm dev", url: "http://localhost:5173", reuseExistingServer: true },
});
