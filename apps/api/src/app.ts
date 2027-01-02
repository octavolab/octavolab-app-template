import Fastify, { type FastifyError } from "fastify";
import fastifyStatic from "@fastify/static";
import path from "node:path";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import { serializerCompiler, validatorCompiler, jsonSchemaTransform } from "fastify-type-provider-zod";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { env } from "./config/env.js";
import { healthRoutes } from "./routes/health.js";
import { orderRoutes } from "./routes/orders.js";
import { authRoutes } from "./routes/auth.js";
import { webhookRoutes } from "./routes/webhooks.js";
import { userRoutes } from "./routes/users.js";
import { meRoutes } from "./routes/me.js";
import { productRoutes } from "./routes/products.js";
import { AppError } from "./lib/errors.js";

/** A client-sent X-Request-Id is reused only if it is short and safe to log; anything else gets a fresh UUID. */
export const REQUEST_ID_PATTERN = /^[\w-]{1,64}$/;
export function requestIdFrom(header: string | string[] | undefined): string {
  return typeof header === "string" && REQUEST_ID_PATTERN.test(header) ? header : randomUUID();
}

/** Browser features the app never uses are switched off for the page and every frame. `payment` is left alone for Stripe. */
const PERMISSIONS_POLICY = "accelerometer=(), browsing-topics=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), usb=()";

export async function buildApp(opts: { logStream?: { write(line: string): void }; webRoot?: string } = {}) {
  // Folder with the built web app. Tests pass their own; the image and `pnpm start` serve apps/web/dist.
  const webRoot = opts.webRoot ?? path.resolve(process.cwd(), "apps/web/dist");
  const redact = ["req.headers.authorization", "req.headers.cookie", "req.body.password"];
  const app = Fastify({
    // logStream lets tests capture structured logs (security events); production logs to stdout.
    logger: opts.logStream ? { level: "info", redact, stream: opts.logStream } : { level: env.NODE_ENV === "test" ? "silent" : "info", redact },
    genReqId: (req) => requestIdFrom(req.headers["x-request-id"]),
    trustProxy: (_addr: string, hop: number) => hop < 1, // trust only the Lightsail public endpoint (one hop; confirm on the first deploy): `true` trusts a client-sent X-Forwarded-For and defeats the rate limits
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Stripe Elements (checkout) needs its script, its iframes and its API; nothing else leaves 'self'.
  await app.register(helmet, { contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], frameAncestors: ["'none'"],
    scriptSrc: ["'self'", "https://js.stripe.com"],
    frameSrc: ["'self'", "https://js.stripe.com", "https://hooks.stripe.com"],
    connectSrc: ["'self'", "https://api.stripe.com"],
    // helmet's defaults allow fonts and styles from any https: origin plus inline <style>. The app ships its own CSS
    // file and no web fonts; React sets the few dynamic styles through the CSSOM, which style-src does not block.
    fontSrc: ["'self'"], styleSrc: ["'self'"],
  } } });
  await app.register(cors, { origin: [env.APP_URL], credentials: true });
  await app.register(cookie, { secret: env.SESSION_SECRET });
  // Rate-limit counters: Redis when REDIS_URL is set (shared by every API instance); otherwise process memory, which is
  // only correct while the service runs ONE API instance (each instance would count separately). See SECURITY.md.
  const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { connectTimeout: 500, maxRetriesPerRequest: 1 }) : undefined;
  if (redis) app.addHook("onClose", async () => { await redis.quit(); });
  // skipOnError: if Redis is down, ordinary routes keep serving (fail open); the login route overrides this and fails closed.
  await app.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: "1 minute", nameSpace: "rl:", skipOnError: true, ...(redis ? { redis } : {}) });
  app.decorate("redis", redis);
  await app.register(swagger, { openapi: { info: { title: "OctavoLab app template API", version: "1.0.0" }, components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: "sid" } } } }, transform: jsonSchemaTransform });

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-request-id", req.id);
    reply.header("permissions-policy", PERMISSIONS_POLICY);
    // API answers carry account data: never stored by a browser or proxy unless a route says otherwise.
    if (req.url.startsWith("/api") && !reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
  });

  app.setErrorHandler((err: FastifyError & Partial<AppError>, req, reply) => {
    const requestId = req.id;
    if (err.validation || (err.statusCode && err.statusCode < 500)) {
      return reply.status(err.statusCode ?? 400).send({ code: err.code ?? "VALIDATION", message: err.message, requestId });
    }
    if (err instanceof AppError) {
      return reply.status(err.status).send({ code: err.code, message: err.message, requestId });
    }
    req.log.error({ err, requestId }, "unhandled error");
    return reply.status(500).send({ code: "INTERNAL", message: "Unexpected error", requestId });
  });

  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(authRoutes, { prefix: "/api/v1" });
  await app.register(orderRoutes, { prefix: "/api/v1" });
  await app.register(userRoutes, { prefix: "/api/v1" });
  await app.register(meRoutes, { prefix: "/api/v1" });
  await app.register(productRoutes, { prefix: "/api/v1" });
  await app.register(webhookRoutes, { prefix: "/api/v1" });
  // OpenAPI 3 document generated from the zod route schemas; the committed copy is docs/openapi.json (kept in sync by a test).
  if (env.NODE_ENV !== "production") app.get("/api/openapi.json", { schema: { hide: true } }, async () => app.swagger());
  // Vite puts a content hash in every file under <root>/assets, so those never change: cache them for a year.
  // Everything else (index.html, also served as the SPA fallback) must be revalidated on each load so a deploy is picked
  // up. The test is the first folder below the web root, not "assets" anywhere in the path: a root that itself lives
  // under some .../assets/... folder, or a nested other/assets/, must not turn index.html or unhashed files immutable.
  await app.register(fastifyStatic, {
    root: webRoot, wildcard: false, cacheControl: false,
    setHeaders: (res, filePath) => { res.header("cache-control", path.relative(webRoot, filePath).split(path.sep)[0] === "assets" ? "public, max-age=31536000, immutable" : "no-cache"); },
  });
  // Unknown paths. The API answers JSON. A plain 404 goes to: a path that names a static file (its last segment ends
  // in one of the extensions below, e.g. /sitemap.xml or /backup.zip), any miss under /assets (a stale hashed file),
  // a path with a dot folder or dot file (/.env, /.git/config), and a path that still holds an escape or a NUL after
  // decoding (/sitemap%252Exml, /robots.txt%00). Anything else is a client-side route and gets the page, also when
  // its last segment has a dot that is not a file extension (/orders/v1.2, /users/jane@example.com).
  // Before, every unknown path came back as index.html with 200 (seen in the URL list of the ZAP baseline of
  // 2027-01-02 for /robots.txt and /sitemap.xml), which hides broken links and hands HTML to whatever asked for a
  // script. Two limits to know: a client-side route may not end in a listed extension (/files/report.pdf as a screen
  // is a 404 on reload), and real dot files are not served (@fastify/static skips them; add an explicit route if
  // /.well-known/... is ever needed). A project that serves another kind of static file adds its extension here.
  const STATIC_FILE = /\.(?:js|mjs|css|map|json|xml|txt|ico|png|jpe?g|gif|svg|webp|avif|woff2?|ttf|otf|eot|webmanifest|pdf|html?|wasm|mp4|webm|mp3|php|aspx?|jsp|cgi|zip|gz|tgz|tar|rar|7z|sql|bak|old|swp|ya?ml|toml|ini|conf|env|key|pem|crt|log|csv|rss|atom)$/i;
  const namesAFile = (url: string): boolean => {
    const query = url.indexOf("?");
    let pathname = query === -1 ? url : url.slice(0, query);
    try { pathname = decodeURIComponent(pathname); } catch { return true; } // defensive only: Fastify answers 400 to a malformed escape before this runs
    // Trailing slashes are cut with a loop, not with /\/+$/: that regex is quadratic on a long run of slashes that is
    // not at the end, and this handler is reachable without a session.
    let end = pathname.length;
    while (end > 1 && pathname.charCodeAt(end - 1) === 47) end--;
    pathname = pathname.slice(0, end);
    if (pathname.includes("%") || pathname.includes("\0")) return true;
    if (pathname === "/assets" || pathname.startsWith("/assets/")) return true;
    return STATIC_FILE.test(pathname) || pathname.split("/").some((segment) => segment.startsWith("."));
  };
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api")) return reply.code(404).send({ code: "NOT_FOUND", message: "route not found", requestId: req.id });
    if (namesAFile(req.url)) return reply.code(404).header("cache-control", "no-store").type("text/plain; charset=utf-8").send("Not found");
    return reply.sendFile("index.html");
  });
  return app;
}
