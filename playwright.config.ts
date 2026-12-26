import { defineConfig, devices } from "@playwright/test";
/**
 * Each project is a different client: an address from TEST-NET-3 (RFC 5737) in X-Forwarded-For. Locally and in CI the
 * only hop is the Vite proxy, which the API trusts (one hop), so its limits count each viewport separately: 100 requests
 * per minute per address and 5 logins per minute per (email, address). Measured in CI (run 51932500558): 26 API requests
 * per project, 104 in 17 s for the four, which on a single address is over the 100 per minute limit.
 * Not verified against staging: a real proxy in front replaces or appends the address, the four projects count as one
 * client there, and a run against a deployed URL needs --workers=1.
 */
const client = (host: number) => ({ extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${host}` } });

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  // CI: the whole run stops after 10 minutes instead of holding the job (a hang on 22 Oct 2026 ran to the job timeout).
  globalTimeout: process.env.CI ? 10 * 60_000 : 0,
  // Projects run in parallel: every viewport signs in with its own seeded accounts (e2e/app.spec.ts) and reaches the
  // API as its own client address (see `client` below), so no project can revoke another one's session or spend its
  // rate limit. Until 2026-12-26 they shared two accounts and had to run on one worker.
  workers: process.env.CI ? 4 : undefined,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  // reducedMotion: styles.css cuts transitions to 0.01 ms under prefers-reduced-motion, so axe never samples a colour
  // halfway through a transition. Suspected, not proven, cause of the `color-contrast` failure the 2FA screen showed on
  // the first try at 390 px in CI (runs 51558025907 and 51933831195); see the open item in docs/learnings.md.
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173", trace: "on-first-retry", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    { name: "mobile-390", use: { ...devices["iPhone 12"], viewport: { width: 390, height: 844 }, ...client(39) } },
    { name: "tablet-768", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, ...client(76) } },
    { name: "laptop-1024", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 }, ...client(102) } },
    { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...client(144) } },
  ],
  webServer: process.env.CI ? undefined : { command: "pnpm dev", url: "http://localhost:5173", reuseExistingServer: true },
});
