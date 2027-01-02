import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Environment must be set before the app (and its env schema) is imported.
Object.assign(process.env, {
  NODE_ENV: "test", DATABASE_URL: "postgresql://x:y@localhost:5432/z", SESSION_SECRET: "s".repeat(40), APP_URL: "http://localhost:5173", OPS_EMAIL: "ops@test.invalid", RATE_LIMIT_MAX: "1000",
  INTEGRATIONS_MODE: "fake", TOTP_ENC_KEY: Buffer.alloc(32, 7).toString("base64"),
});
delete process.env.REDIS_URL;

vi.mock("@octavolab/db", async () => (await import("./test-support/prisma-stand-in.js")).dbModule);

const IMMUTABLE = "public, max-age=31536000, immutable";
let app: Awaited<ReturnType<typeof import("./app.js")["buildApp"]>>;
let base: string;

beforeAll(async () => {
  // The web root deliberately sits below a folder called "assets": only <root>/assets may be immutable.
  base = mkdtempSync(path.join(tmpdir(), "static-cache-"));
  const webRoot = path.join(base, "assets", "site");
  mkdirSync(path.join(webRoot, "assets"), { recursive: true });
  mkdirSync(path.join(webRoot, "other", "assets"), { recursive: true });
  writeFileSync(path.join(webRoot, "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(path.join(webRoot, "robots.txt"), "User-agent: *\nDisallow: /api/\n");
  writeFileSync(path.join(webRoot, "assets", "index-abc123.js"), "console.log(1)");
  writeFileSync(path.join(webRoot, "other", "assets", "plain.js"), "console.log(2)");
  const { buildApp } = await import("./app.js");
  app = await buildApp({ webRoot });
});
afterAll(async () => { await app.close(); rmSync(base, { recursive: true, force: true }); });

describe("cache headers of the web app", () => {
  it("the page is revalidated on every load", async () => {
    const res = await app.inject({ method: "GET", url: "/" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("a hashed file under /assets is cached for a year", async () => {
    const res = await app.inject({ method: "GET", url: "/assets/index-abc123.js" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe(IMMUTABLE);
  });

  it("the SPA fallback serves index.html and is revalidated", async () => {
    const res = await app.inject({ method: "GET", url: "/orders/123" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("<title>app</title>");
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("a missing file is a plain 404, never the page; a real file in the web root is served", async () => {
    for (const url of ["/sitemap.xml", "/assets/index-old.js", "/favicon.ico?v=2"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(404);
      expect(res.headers["content-type"], url).toContain("text/plain");
      expect(res.body, url).not.toContain("<title>");
      expect(res.headers["cache-control"], url).toBe("no-store");
    }
    const robots = await app.inject({ method: "GET", url: "/robots.txt" });
    expect(robots.statusCode).toBe(200);
    expect(robots.body).toContain("Disallow: /api/");
    expect(robots.headers["cache-control"]).toBe("no-cache");
    // A client-side route with a dot in the middle is still a route.
    const route = await app.inject({ method: "GET", url: "/orders/v1.2/items" });
    expect(route.statusCode).toBe(200);
    expect(route.body).toContain("<title>app</title>");
  });

  it("only the top-level assets folder is immutable, and an unknown API route is a JSON 404 that is never stored", async () => {
    const nested = await app.inject({ method: "GET", url: "/other/assets/plain.js" });
    expect(nested.statusCode).toBe(200);
    expect(nested.headers["cache-control"]).toBe("no-cache");
    const api = await app.inject({ method: "GET", url: "/api/v1/nope" });
    expect(api.statusCode).toBe(404);
    expect(api.json().code).toBe("NOT_FOUND");
    expect(api.headers["cache-control"]).toBe("no-store");
  });
});
