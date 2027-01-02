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

  it("a missing static file is a plain 404 with the security headers, never the page", async () => {
    const missing = [
      "/sitemap.xml", "/assets/index-old.js", "/favicon.ico?v=2", "/missing.webmanifest", "/sitemap.xml/", "/sitemap%2Exml", "/.env", "/.git/config",
      "/backup.zip", "/db.sql", "/wp-login.php", "/config.yml", "/server.key", "/foo.js.bak", "/a.csv", "/feed.rss", // what scanners ask for
      "/assets", "/assets/", "/assets/chunk-old", // any miss under /assets
      "/sitemap%252Exml", "/robots.txt%00", // double encoding and NUL
    ];
    for (const url of missing) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(404);
      expect(res.headers["content-type"], url).toContain("text/plain");
      expect(res.body, url).toBe("Not found");
      expect(res.headers["cache-control"], url).toBe("no-store");
      expect(String(res.headers["content-security-policy"]), url).toContain("default-src 'self'");
      expect(String(res.headers["permissions-policy"]), url).toContain("camera=()");
      expect(res.headers["x-content-type-options"], url).toBe("nosniff");
    }
    // A malformed escape never reaches the handler: Fastify answers 400, not the page.
    const bad = await app.inject({ method: "GET", url: "/bad%E0%A4%A.txt" });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).not.toContain("<title>");
    for (const method of ["HEAD", "POST"] as const) {
      const res = await app.inject({ method, url: "/sitemap.xml" });
      expect(res.statusCode, method).toBe(404);
      expect(res.headers["content-type"], method).toContain("text/plain");
      expect(res.headers["cache-control"], method).toBe("no-store");
    }
  });

  it("a very long run of slashes is answered fast (no quadratic regex on an unauthenticated path)", async () => {
    // 60,000 slashes took 2.3 s with /\/+$/ (review of 2027-01-02). The loop is linear: the limit below is loose on
    // purpose so a slow CI runner does not fail it, and still 10 times under the old cost.
    const url = `/${"/".repeat(60_000)}a`;
    const started = performance.now();
    const res = await app.inject({ method: "GET", url });
    const elapsed = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(200);
  });

  it("a real file in the web root is served", async () => {
    for (const method of ["GET", "HEAD"] as const) {
      const robots = await app.inject({ method, url: "/robots.txt?x=1" });
      expect(robots.statusCode, method).toBe(200);
      expect(robots.headers["cache-control"], method).toBe("no-cache");
    }
    expect((await app.inject({ method: "GET", url: "/robots.txt" })).body).toContain("Disallow: /api/");
  });

  it("a client-side route gets the page even when a segment has a dot that is not a file extension", async () => {
    for (const url of ["/orders/v1.2/items", "/orders/v1.2", "/users/jane@example.com", "/products/sku-1.5", "/docs/1.0", "/orders?file=a.csv", "/orders/123/"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, url).toContain("<title>app</title>");
      expect(res.headers["cache-control"], url).toBe("no-cache");
    }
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
