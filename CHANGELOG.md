# Changelog
All notable changes to this project are documented here (Keep a Changelog, semver).

## [Unreleased] - staging deployment hardening

### Fixed (2027-01-02, ZAP baseline run 53280487075)
- A path that names a static file and does not exist (`/sitemap.xml`, a stale `/assets/*.js`) now answers 404 in plain
  text, and so does any path with a dot folder or dot file (`/.env`, `/.git/config`). Before, the SPA fallback
  returned `index.html` with 200 for any unknown path; the URL list of the ZAP report showed the page coming back for
  `/robots.txt` and `/sitemap.xml` (ZAP raised no alert for it). "Static file" is a fixed list of extensions (js, css,
  xml, txt, images, fonts and the like), so a client-side route such as `/orders/v1.2` or `/users/jane@example.com`
  still gets the page. Any miss under `/assets` and paths that still hold an escape or a NUL after decoding are 404
  too. Limits: a client-side route may not end in a listed extension, and real dot files are not served. Trailing
  slashes are cut with a loop: the regex first used for it was quadratic on a long run of slashes (found in review,
  never merged). Added `apps/web/public/robots.txt` (`Disallow: /api/`).
- `SECURITY.md` lists the 4 ZAP warnings of the last read (before this change) and why each is accepted; none is
  ignored in the scanner. To be read again after the first nightly that includes this change.
- CI, follow-up to the Playwright retry from its review: the watcher prints nothing when its sleep is killed, apt
  waits up to 60 s for the dpkg lock, the dpkg repair is capped at 60 s, the mirror `sed` also covers `https://` and
  `*.list`, and a mirror list left with only comments gets archive.ubuntu.com.
### CI (2027-01-02)
- `quality`: the Playwright system packages get a second try. On 1 Jan 2027 the runner's first apt mirror served
  181 kB/s and the nightly's `quality` went red at the 8 min limit with no fault in the code (run 53125958793;
  `quality` green on re-run); the same happened on a PR run on 2 Jan (53303650993, 258 kB/s). Now: 4 min as the runner
  comes, then 5 min with azure.archive.ubuntu.com taken out of `/etc/apt/apt-mirrors.txt`, after `dpkg --configure -a`.
  The run page shows a warning when the second try is used and says whether the mirror was really removed. Both
  failing is still an error; no check is skipped. Job limit 30 to 35 min so both tries and E2E fit.

### Security (2027-01-01, nightly osv-scanner red since 2026-12-30)
- Overrides in `pnpm-workspace.yaml` force patched transitive versions: minimatch 11.0.26 (GHSA-p9q2-3w37-w9wr,
  GHSA-69rp-mmxg-f33g, GHSA-x3pc-7mcg-p4r2), @isaacs/nonrecursive-glob-match 1.1.13 and js-yaml 4.3.3
  (GHSA-2xrw-5p2q-h55j), all dev only; glob 15.0.14 under @fastify/static (GHSA-ph72-6qx5-m2gq, GHSA-w4g8-mp59-hhc3),
  which is runtime. @fastify/static asks for glob ^14 and the fixes exist only in glob 15, so the security job now
  checks on the booted image that `/` and one `/assets/*.js` file answer 200 and that no other glob major is
  installed. `pnpm audit`: no known vulnerabilities. No entry added to `minimumReleaseAgeExclude` or
  `trustPolicyExclude`; the PR waited until the fixed versions were 7 days old. Remove the overrides when the
  parents require the fixed versions.

### Security (2026-12-27, first ZAP baseline against staging, issue #36: 0 failures, 7 warnings)
- CSP: `style-src` and `font-src` are now `'self'` only. helmet's defaults allowed any `https:` origin and inline
  styles (ZAP 10055, wildcard directive and `unsafe-inline`). The app ships one CSS file and no web fonts.
- `Permissions-Policy` sent on every response: accelerometer, browsing-topics, camera, geolocation, gyroscope,
  magnetometer, microphone and usb are off; `payment` is left alone for Stripe (ZAP 10063).
- Caching (ZAP 10015 and 10049): every `/api` answer carries `Cache-Control: no-store` unless the route sets its own;
  `index.html` (also the SPA fallback) is `no-cache`; hashed files under `/assets` are `public, max-age=31536000,
  immutable`. Before, everything was `public, max-age=0`.
- Cache rule fixed after review: a file is immutable only when the first folder below the web root is `assets`
  (`path.relative(root, file).split(path.sep)[0]`). The earlier check looked for `/assets/` anywhere in the absolute
  path, so a web root deployed under such a folder would have made `index.html` immutable. `buildApp` takes an
  optional `webRoot`; new tests cover `/`, a hashed asset, the SPA fallback, a nested `other/assets/` and an unknown
  API route. README test counts corrected (157 api, 22 web, 27 integration adapters).
- Not changed: `Cross-Origin-Embedder-Policy` (ZAP 90004) is not sent, because `require-corp` would block the Stripe
  frames; "Modern Web Application" (10109) is informational. Both will keep appearing in the nightly report.
- CI checks these headers on the real image; a unit test covers the API side.

### Changed (2026-12-26, E2E accounts per viewport)
- E2E: each viewport signs in with its own seeded customer and staff account, so the four projects run in parallel
  again (4 workers in CI) instead of the single worker set on 2026-12-24. 1440 keeps the demo accounts
  (`customer@example.com` and the owner `admin@example.com`); 390, 768 and 1024 use `e2e-customer-<width>@example.com`
  and `e2e-staff-<width>@example.com` (admin role), which the seed creates only with `SEED_E2E_ACCOUNTS=1`, against a
  local database and never with `NODE_ENV=production`. The owner role is therefore exercised at 1440 only.
- Each project reaches the API as its own client address (TEST-NET-3 in `X-Forwarded-For`; locally and in CI the only
  hop is the Vite proxy), so the global and login rate limits count per viewport. No limit was changed. Against a
  deployed URL the four projects count as one client: run with `--workers=1`.
- E2E runs with `prefers-reduced-motion` (the app then cuts transitions to 0.01 ms). This addresses the suspected
  cause of an intermittent `color-contrast` failure on the 2FA screen at 390 px; the element was never identified and
  the failure could not be reproduced locally, so it stays an open item in `docs/learnings.md`. An axe failure now
  names the element, and CI prints a warning on the run page whenever Playwright reports a flaky test.
- CI asserts, by the guard's own message, that the seed refuses the E2E accounts with `NODE_ENV=production` and with a
  database that is not on localhost.
- A failed seeded login now fails the test with the missing setup named, instead of a timeout on the next screen.

### Removed (2026-12-26, unused bullmq)
- `bullmq` removed from `apps/api`: no file imported it (`ioredis` is used and stays). With it go `cron-parser` and
  the rest of its tree (123 lockfile lines), so `osv-scanner.toml` is deleted: the `GHSA-r9w7-75q6-r884` ignore has
  nothing left to ignore and `pnpm audit` reports no known vulnerabilities. `msgpackr-extract` leaves
  `onlyBuiltDependencies` (it was only a bullmq dependency). BullMQ stays on the roadmap and returns with the first queue.

### Fixed (2026-12-25, zap-nightly)
- `zap-nightly` never had a target: `vars.STAGING_URL` belongs to the `staging` environment and the job did not declare
  it, so ZAP ran with an empty `-t` and exited 3 every night. The job now runs in the `staging` environment and stops
  with a clear error if the URL is empty or not https.

### Changed (2026-12-25, pinned GitHub Actions)
- `ci.yml` actions moved to their latest stable release older than 7 days, each pinned by full commit SHA:
  `actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1, `actions/setup-node` v7.2.0, `actions/upload-artifact` v7.0.2,
  `aws-actions/configure-aws-credentials` v6.3.3, `zaproxy/action-baseline` v0.15.0. All run on node24 (the node20
  deprecation warning goes away). `aquasecurity/trivy-action` v0.36.0 was already the latest release. No input changed:
  the ones this workflow uses (`fetch-depth`, `node-version`, `cache: pnpm`, `name`, `path`, `role-to-assume`,
  `aws-region`, `target`) keep their meaning in the new majors.

### Fixed (2026-12-24, nightly CI failures: osv-scanner, trivy, E2E and a flaky unit test)
- Dependencies raised to patched, mature releases (all older than `minimumReleaseAge`): `vite` ^6.4.6 (web), `zod` ^4.6.7,
  `fastify-type-provider-zod` ^5.1.0 and `@fastify/static` ^10.1.12 (api), `@typescript-eslint/*` ^8.76.0 (root).
- `pnpm-workspace.yaml` overrides force patched transitive versions: `cross-spawn` ^7.1.2, `semver` 7.x ^7.8.6 and
  `semver` 6.x ^6.3.2. No trust or release-age exception was added; two expired ones were removed (`semver@6.3.1` in
  `trustPolicyExclude`, no longer in the lockfile, and the vitest `minimumReleaseAgeExclude` due on 2026-10-23).
  `eslint-config-prettier` 9.1.2 and `pino` 9.14.0 are deliberately unchanged (pnpm flags their newer releases under
  `trustPolicy: no-downgrade`).
- `osv-scanner.toml`: `GHSA-r9w7-75q6-r884` (cron-parser through bullmq 5) ignored until 2027-02-28; the app does not
  import bullmq or schedule cron jobs, so the parser never receives input.
- zod 4 removed `.innerType()` on refined objects: `routes/mfa.ts` builds the `/auth/2fa/disable` body from a shared
  `SecondFactorShape` (same validation: strict object, exactly one of `code` or `recoveryCode`).
- Image: trivy failed the PR on 9 HIGH findings in busybox 1.37.0-r31 of the 2026-10-22 base digest (CVE-2026-124747,
  CVE-2026-140044, CVE-2026-38754). Both `FROM` lines now pin `node:22-alpine` to its current digest (Node 22.24.0,
  Alpine 3.25, published 2026-12-16, older than the 7-day cooldown). That base still ships busybox 1.38.0-r9 with
  CVE-2026-124747, so the runtime stage also upgrades `busybox`, `busybox-binsh` and `ssl_client` from the Alpine
  repository with a `>=1.38.0-r12` floor; to be removed when the pinned base carries the fix.
- E2E runs with one Playwright worker (CI and local): on the ubuntu-26.04 runner Playwright started 2 workers and the shared
  seeded accounts collided (sign-out revokes every session of the user: 401 during checkout, then the login rate limit).
- Secret strength check: the `xxxx` placeholder fragment matched case-insensitively inside correctly generated base64
  secrets (about 1 in 17,000), so production could refuse a good `SESSION_SECRET` at boot and the unit test that draws
  2,000 random secrets failed in about 11 % of runs (it failed `quality` in run 51574804553). The filler rule is now
  eight `x` in a row; regression test added.
- zod 4 words validation errors differently: the `message` text of 400 responses changes (status and error code do not;
  the web app maps errors by status).
- `docs/openapi.json` regenerated with zod 4 native JSON Schema (documentation only: key order, e-mail `pattern`,
  safe-integer bounds; non-strict request bodies no longer print `additionalProperties: false`, runtime still strips
  unknown keys as before).

### Security
- `infra/deploy.sh` no longer prints the `create-container-service-deployment` response, which contained every container's
  environment (secrets). Past CI logs of staging deploys may contain secrets (see `docs/secrets.md`).
- Owner bootstrap through `BOOTSTRAP_OWNER_EMAIL`/`BOOTSTRAP_OWNER_PASSWORD` removed (the password stayed in the Lightsail
  deployment history). Replaced by the `create-owner` CLI: password from a hidden prompt or stdin only, never arguments or
  env; never modifies an existing user (exit 3). Any `BOOTSTRAP_*` variable makes the API refuse to boot in production (unit; CI image boot).
- Production refuses weak secrets at boot: `SESSION_SECRET` (length, placeholders, repeated pattern, distinct characters,
  entropy), `TOTP_ENC_KEY` (non-random bytes), `DATABASE_URL` (short or placeholder password, localhost). Messages never
  contain values (unit; CI image boot).
- Threat model `docs/secrets.md`; rotation runbook (EN/ES), including why `TOTP_ENC_KEY` must not be rotated naively.
  ADR 0006 (proposed): ECS Fargate + Secrets Manager.

### Changed
- `INTEGRATIONS_MODE` is `fake | test | live`, case-insensitive, normalized by one shared function for the API, worker and
  integrations package; `sandbox` is accepted as the old name of `test`; invalid values fail fast. `test` and `live` require
  `PAYMENTS_PROVIDER=stripe` with a matching Stripe key and webhook secret, and `MESSAGING_PROVIDER=resend` with its key
  and sender (unit). API and worker log one `"event":"startup"` line with version and mode. Staging stays `fake`.
- Version: the git SHA is baked into the image (`--build-arg GIT_SHA` -> `/app/VERSION`); `/api/health` `version` no longer
  comes from the `APP_VERSION` env var, which went stale (health `5cae0a9` vs env `9553b0e`). `APP_VERSION` is removed on deploy.
- `infra/deploy.sh`: aborts if a deployment is in progress or the active deployment changes during the run (no silent
  overwrite of console edits); builds the environment from the ACTIVE deployment (`infra/deploy_env.py`, unit-tested in
  CI) and prints added/removed/changed key names only; the worker always receives the app's values; refuses a dirty
  working tree; waits for the NEW deployment version to be ACTIVE and prints container log tails on failure.
- `infra/smoke.sh` waits up to `SMOKE_WAIT_SECONDS` (default 180) for the new SHA: on 23 Oct 2026 Lightsail reported the deployment ACTIVE while `/api/health` still answered the previous SHA (run 39944893279); the HSTS check no longer uses `grep -q` under `pipefail`.
- `infra/smoke.sh` always asserts `version` == deployed git SHA (default `git rev-parse --short=7 HEAD`) and parses JSON.
- CI: image built with the SHA; the image boot step asserts version and mode, runs `create-owner` as a one-shot container
  (and again: exit 3), and proves a weak secret and a `BOOTSTRAP_*` variable stop the server.

## [0.7.5] - 2026-10-23
Production readiness (SECURITY.md accepted items).
### Added
- Alerts in the worker every 60 s: `mfa_failed_spike` (MFA_FAILED_ALERT_THRESHOLD failed codes in 15 min, default 10) and `outbox_dead_letter`, posted to `ALERT_WEBHOOK_URL` (https; required when `INTEGRATIONS_MODE=live`) with a one-hour cooldown per rule; never through the outbox (unit).
- Migration `20261022120000_alert_indexes` (expand only): `AuditLog(action, createdAt)` and `Outbox(deadLetteredAt)`.
- ADR 0005: migrations stay at app container start on Lightsail (no network path from CI to a private database, no one-shot tasks); `validate:sql` now fails when a migration's `ROLLBACK.md` does not declare "Expand only", "Contract step" or "Initial migration".
- Runbook: step-by-step restore test with measured recovery time; snapshot before every production deploy; "Alerts" section.
### Changed
- `REQUIRE_PRIVILEGED_2FA=true` now also forces the `operations` role to enroll and keep 2FA (it reads every order of the tenant) (unit).
### Moved here from the 0.7.4 notes
- `WriteOnlyProjectTaggedResources` also requires `aws:ResourceTag/env = ${ENV_NAME}`: the staging role can no longer deploy to production resources (tag existing staging resources `env=staging` before applying).
- `quality` job `timeout-minutes: 30` (the E2E step hung once on 22 Oct 2026).
### Fixed after the independent reviews (same release)
- Production gate in AWS: the prod role trusts only an OIDC subject customized with `repo`, `context`, `ref` and `actor_id` (environment `production`, a `v*` tag and the approver's numeric id); residual risk documented; the workflow `if` (now also `github.triggering_actor`) is defense in depth (infra/README "Production gate"). `deploy-prod` gets `timeout-minutes: 45` and a concurrency group; `deploy.sh prod` snapshots the database after the image push and waits until the snapshot is `available` before deploying (fails closed); the deploy policy gains `GetRelationalDatabaseSnapshot`.
- Alerts: the cooldown starts only after a successful delivery; dead letters are counted since the evaluation time of the last delivered alert.
- CI: browser install and E2E split into their own steps with timeouts (10 and 15 min), a readiness check for the API and the web preview, and a 10-minute Playwright global timeout in CI; the E2E step had hung until the job timeout twice on 22 Oct 2026. On 23 Oct the job log showed the network was fine and the step silent afterwards; most likely a debconf question waiting on stdin (Playwright's own `sudo` drops `DEBIAN_FRONTEND`). The system deps are now installed by the workflow as root with `DEBIAN_FRONTEND=noninteractive`, stdin closed, apt read timeouts and retries, an 8-minute bound and a process-tree dump at 7 minutes [to confirm on the next runs].
- Runbook: 0.7.5 rollout note for operations users; restore test re-runs the deploy job instead of pushing to `main`.
- SECURITY.md: the signed sign-off table is restored as signed; changes go to "Amendment 1", pending Jaime's re-sign.
- Docs: `env=prod` tag for production resources; negative IAM test; ADR 0005 lock note; restore test with `INTEGRATIONS_MODE=fake`; Slack is the webhook format known to work.
### Not done (stays open)
- Node 24: the `node:24-alpine` digest could not be resolved from the build session (no registry access); Dependabot (docker) proposes it after its cooldown. Node 22 is in maintenance until April 2027.
- Restore test: procedure written; it runs in Jaime's AWS session with a temporary paid database.
- Passkeys (WebAuthn).

## [0.7.4] - 2026-10-22

### Security
- `ProjectSecrets` in `infra/iam-policy-project.json` is scoped per environment (`${PROJECT_NAME}/${ENV_NAME}-*`): the staging deploy role can no longer read `<project>/prod`. One policy per environment (`infra/README.md`). The live AWS policy must be updated by Jaime before the production secret exists (N07).

### Docs
- `CLAUDE.md` points to kit `octavolab-core@7.4.0`.
- LOGBOOK: smoke failure of run 39784069128 recorded (fixed by 573d10c) and the independent audit result.

## [0.7.3] - 2026-10-22

### Final audit follow-ups (48/50 with Cumplimiento at 4)
- Recovery codes: 23 symbols, 115 bits each (`XXXXX-XXXXX-XXXXX-XXXXX-XXX`), above the 112 bits of ASVS 2.6.2; older 50-bit codes stay valid until regenerated (unit).
- Secrets: `infra/deploy.sh` merges the AWS Secrets Manager secret `<PROJECT_NAME>/<env>` into the app container (the worker inherits it); the deploy policy can read only that project's secrets. ASVS 6.4.1 stays Partial until the secret exists and a deploy log shows the merge.
- The E2E comment uses the new variable name.
- ASVS 6.4.1 Met for staging: the secret exists and every deploy merges it (CI notice, run 39786567499).
- Staging secret seeded automatically (once) from the active Lightsail environment when the deploy role has `ProjectSecrets` (`GetSecretValue`, `DescribeSecret`, `CreateSecret`, `TagResource` on `<PROJECT_NAME>/*` only); values never printed; never in production.
- `deploy.sh` reads secrets fail-closed: production stops on any Secrets Manager error; outside production only a missing secret or a role without `ProjectSecrets` falls back, with a CI warning.
- ASVS L2 checklist signed by Jaime Blum (CTO) on 2026-10-22, with the open items accepted before production listed in `SECURITY.md`.
- Deploys: one staging deploy at a time (`concurrency`), `deploy.sh` waits while Lightsail is deploying and until the new deployment is RUNNING, and the smoke test checks the deployed version. A real run (39776447566) failed because two pushes deployed at once. The smoke checks also failed open (`grep && echo` under `set -e`); they now exit 1.
- First-access bootstrap: with `BOOTSTRAP_OWNER_EMAIL` and `BOOTSTRAP_OWNER_PASSWORD` set, the API creates the demo tenant, demo products and the first owner at start; idempotent, never overwrites a user, never logs the password (unit). Runbook: "First access".

## [0.7.2] - 2026-10-22

### Independent re-audit (44/50) follow-ups
- Supply chain: base and service images pinned by digest (`node:22-alpine`, `postgres:16-alpine`, `redis:7-alpine`, `semgrep/semgrep`); `lightsailctl` installed with `go install ...@v1.0.8` (version pinned, verified by the Go checksum database) instead of an unpinned `latest` download inside the jobs that hold AWS credentials.
- CI boots the real image against PostgreSQL (`migrate deploy`, server start, `/api/health` ok, and no npm or build tools in the runtime image) before trivy.
- Real web UI (apps/web), ES/EN, 390 to 1440 px, axe-checked: sign-in with 2FA step, catalog, cart, checkout (Idempotency-Key reused per cart; Stripe Elements only with a real client secret and publishable key, otherwise a labelled demo state with no card fields), "My orders" with cursor paging; staff 2FA enrollment (inline SVG QR, recovery codes shown once) and product management. Playwright E2E for both flows at 4 widths.
- Seed creates `customer@example.com` only when `SEED_CUSTOMER_PASSWORD` is set; CI seeds with random per-run passwords and a per-run `TOTP_ENC_KEY`.
- CSP allows only what Stripe Elements needs (`js.stripe.com`, `hooks.stripe.com`, `api.stripe.com`); `/auth/me` returns the email (unit).
- Staging is live on Lightsail, deployed by CI through the OIDC role (no keys); smoke test passes.
- `REQUIRE_OWNER_2FA` renamed `REQUIRE_PRIVILEGED_2FA` (it covers owners and admins); the old name is still accepted and the new one wins (unit). Route description and OpenAPI say "owners and admins".

## [0.7.1] - 2026-10-22

### Fixed after the first real CI run (run 39741290733)
- Every GitHub Action is pinned to a full commit SHA with the tag as a comment (semgrep `github-actions-mutable-action-tag`); `aquasecurity/trivy-action@0.28.0` no longer resolves and moves to v0.36.0.
- pnpm 10.34.7 (`packageManager`); `pnpm/action-setup` reads it, so the conflicting `version: 9` input is gone.
- Supply-chain settings in `pnpm-workspace.yaml`: `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade`, `blockExoticSubdeps: true`, and `onlyBuiltDependencies` for the reviewed packages with install scripts (Prisma, argon2, esbuild, msgpackr-extract).
- AES-256-GCM: the authentication tag length is fixed at 16 bytes on both sides and a truncated tag is rejected before decryption (semgrep `gcm-no-tag-length`; unit).
- `schema.prisma` used one-line blocks that Prisma rejects (`prisma generate` failed on the first real run; local tests used the in-memory stand-in, so this was only visible in CI). Blocks rewritten one field per line; `prisma validate` passes.
- A test called `$transaction` with a `never`-typed callback that only compiled without a generated client; fixed.
- Dependabot waits 7 days before proposing a new release (`cooldown`), matching `minimumReleaseAge`.
- Dependencies with advisories (osv-scanner, `pnpm audit`): `@fastify/static` 8.3 to 10.1.6 (runtime), vite 5.4 to 6.4.4, vitest 2.1 to 4.1.12, `@vitejs/plugin-react` 4 to 5.2. `pnpm audit`: no known vulnerabilities. rollup is pinned by override to a release older than 7 days; vitest is a dated, dev-only exception to `minimumReleaseAge` (remove after 2026-10-23); `semver@6.3.1` is excluded from `trustPolicy` (old release published before provenance).
- vitest 4 no longer excludes `dist/` by default: compiled tests ran twice. `dist/**` is excluded explicitly.
- vitest 4 measures branches more strictly (82.4 % against the 85 % ratchet). The threshold was NOT lowered: new tests cover the Redis store of the login and 2FA limiters (shared counters, aborted transaction, expiry, the 50,000-key fail-closed bound) and the health probe (Redis ok, odd reply, error; database down). Branches now 85.8 %, lines 97.9 %.
- Runtime image: production dependencies only (fresh `pnpm install --prod --offline` after the build). trivy found a Go stdlib CRITICAL in the esbuild binary, a build tool that was shipping in the image; `prisma` moves to `dependencies` of packages/db because the container runs `migrate deploy`.
- Runtime image: npm, npx and corepack from the base image are removed (trivy found 10 HIGH advisories in npm's bundled dependencies; the app never runs them).
- `.gitleaksignore` lists two reviewed false positives by fingerprint: the RFC 6238 test seed and a fake Resend key in tests.

## [0.7.0] - 2026-10-22

### Security follow-ups from the independent re-audit
- 2FA is required for admins as well as owners when `REQUIRE_OWNER_2FA=true` (unit).
- Owner 2FA cannot be reset by another owner from the API; it follows the runbook (unit).
- Demoting a user to customer clears TOTP and recovery codes (unit).
- `/me/orders` rejects a cursor that is not one of the caller's orders (unit).
Independent audit (43/50): the three code gaps closed. "Unit" means it runs locally and in CI against the in-memory Prisma
stand-in; "PG (CI)" means a PostgreSQL integration test that runs only in CI; "real run" means only a real CI run, provider
sandbox or Lightsail deploy can confirm it.

### Added
- Customer self-service checkout (role `customer`): `POST /api/v1/me/orders` (SKUs and quantities only, priced from the tenant
  catalog), `GET /api/v1/me/orders` (cursor pagination), `GET /api/v1/me/orders/:id`, `POST /api/v1/me/orders/:id/checkout`
  (same `startCheckout`, state machine and provider key `checkout:<orderId>` as staff). Owner filter on every read and on
  checkout (`Order.customerUserId`); Idempotency-Key scoped to tenant and customer and bound to the body (unit, including IDOR
  tests; PG (CI)).
- Tenant price list: `Product` model, `GET /api/v1/products`, `PUT /api/v1/products/:sku` (owner, admin; audited) (unit).
- Resend messaging adapter (`MESSAGING_PROVIDER=resend` in sandbox or live mode; fake stays the default): fetch with a 10 s
  timeout, retries left to the outbox, provider idempotency key `outbox:<eventId>`, classified and sanitized errors
  (`MessagingError`), sandbox restricted to Resend's test inbox; `RESEND_API_KEY` and `MESSAGING_FROM` validated at start-up
  only when needed (unit with a mocked fetch; real send: real run). See `docs/integrations/resend.md`.
- TOTP two-factor authentication (RFC 6238) for owner, admin and operations: enroll, activate, second login step
  (`POST /api/v1/auth/login/mfa`), disable, recovery-code regeneration, owner reset of another user's 2FA
  (`POST /api/v1/users/:id/2fa/reset`). Secrets encrypted with AES-256-GCM (`TOTP_ENC_KEY`), 10 single-use recovery codes
  stored as keyed HMAC, single-use codes, rate limits, audit entries, `REQUIRE_OWNER_2FA` (unit; RFC vectors; PG (CI) for the
  concurrent single-use updates).
- Migrations `20261021130000_product_catalog_customer_orders` and `20261021130100_user_totp_2fa` (expand only, each with
  ROLLBACK.md), replayed in order on PGlite (`validate:sql`, 7 migrations).
- Integration test `apps/api/test/integration/self-service-mfa.int.test.ts` (PG (CI)).

### Changed
- Outbox worker: handlers receive the event id; an error with `retryable === false` is dead-lettered at once.
- `requireAuth` exposes the account (`req.account`) and enforces forced enrollment for owners when `REQUIRE_OWNER_2FA=true`.
- `GET /api/v1/auth/me` adds `mfaEnabled` and `mfaEnrollmentRequired`. `POST /api/v1/auth/login` answers
  `{ mfaRequired: true }` (no session) for accounts with 2FA once the password is correct.
- API tests share one in-memory Prisma stand-in (`apps/api/src/test-support/prisma-stand-in.ts`) whose reads return copies,
  like Prisma.
- Coverage ratchet raised (api: lines 95, branches 85, functions 93; 100 % lines on TOTP and secret-box code).
- `infra/lightsail.json` sets `REQUIRE_OWNER_2FA=true` for the app (and, through deploy.sh, the worker).

### Upgrade notes
- Before deploying 0.7.0 to staging or production, add `TOTP_ENC_KEY` (`openssl rand -base64 32`) to the Lightsail environment:
  with `REQUIRE_OWNER_2FA=true` the API refuses to start without it. Owners must enroll at their next sign-in.
- Seed adds two demo products; customers can only order SKUs that exist and are active in their tenant.

### Tests
- 67 -> 129 unit and API tests (`npx vitest run`); api coverage 95.5/82.4/89.1 -> 97.7/87.6/96.0 (lines/branches/functions);
  integration tests 10 -> 15 (CI only).

## [0.6.0] - 2026-10-21
Independent audit (34/50): every defect below fixed. "Unit" means it runs locally and in CI against the in-memory Prisma
stand-in; "PG (CI)" means a PostgreSQL integration test that runs only in CI; "real run" means only a real CI run or
Lightsail deploy can confirm it.

### Added
- `POST /api/v1/orders/:id/checkout`: draft or confirmed -> `pending_payment` through the state machine, payment intent via the
  PaymentGateway adapter (fake in tests, Stripe in sandbox/live), intent id stored on `Order.paymentIntentId`; idempotent; the
  existing webhook moves the order to `paid` (unit; PG (CI) with the fake adapter).
- `PATCH /api/v1/users/:id/role` (owner only, tenant-scoped, audited, revokes the target's sessions) (unit).
- OpenAPI document at `GET /api/openapi.json` (non-production) and committed as `docs/openapi.json`, kept in sync by a test.
- `pnpm --filter @octavolab/db validate:sql`: replays all migrations in order on PGlite (also a CI step).
- Migrations: `20261021120000_user_session_version`, `20261021120100_order_tenant_required_idempotency_hash`,
  `20261021120200_outbox_dead_letter`, `20261021120300_order_checkout_payment_intent` (each with ROLLBACK.md).
- `infra/README.md`: IAM policy, OIDC model and the checklist for the first real run.

### Fixed (high)
- CI: deploy jobs run only on `push` (the nightly schedule no longer redeploys staging); `id-token: write` only in deploy jobs.
- Sessions: logout and role changes revoke sessions server-side (`User.sessionVersion`, `sv` in the token, user re-read on every
  authenticated request; 401 if missing, version, role or tenant changed) (unit).
- Tenancy: no shared NULL tenant; tenant routes return 403 without a tenant; `Order.tenantId` NOT NULL (unit; PG (CI)).
- IAM policy: `lightsail:CreateContainerServiceRegistryLogin` instead of the invalid `PushContainerImage`; write actions require
  `aws:ResourceTag/project` (real run).
- Dockerfile: openssl in both stages, no Corepack at runtime, `prisma migrate deploy` from `packages/db/node_modules/.bin` (real run).

### Fixed (medium)
- README quick start: `.env` loaded by the API (`--env-file`) and the db scripts (dotenv-cli).
- Idempotency-Key bound to the request (`IdempotencyKey.requestHash`, 422 IDEMPOTENCY_MISMATCH) (unit; PG (CI)).
- Outbox: handler per event type, unknown types never delivered, dead-letter at 8 attempts with an error log, recipient from
  `OPS_EMAIL` (unit).
- Webhook transaction: PostgreSQL integration test for duplicate delivery (P2002), amount and currency mismatch and rollback on
  failure (PG (CI)); docs no longer call the in-memory tests "tested" against a database.
- Auth events: `login_failed` logged with an email fingerprint; AuditLog for login and logout (unit).
- Rate limits: Redis store when `REDIS_URL` is set (PG (CI)), memory otherwise (single-instance limitation documented);
  login limits in two windows: 5 per minute per email + IP (an attacker on another IP cannot lock the owner out) and a soft cap of 30 per hour per account across all IPs (stops distributed guessing; recovers by itself, so an attacker can delay that account's logins for up to an hour, the accepted trade-off); both fail closed if Redis is down, while ordinary routes fail open (unit).
- A succeeded payment for an order that is not payable (for example still draft) is audited as `payment_unapplied` instead of being dropped (unit).
- `/api/health` reports `deps.redis` (ok, down, not_configured) (unit).
- Deploy: the worker container inherits the app container's environment (it validates the same variables) (only confirmable in a real Lightsail deploy).
- Production refuses to start without an explicit `INTEGRATIONS_MODE` (unit).
- AWS credentials documented as OIDC role assumption everywhere (deploy.sh, runbook, onboarding, SECURITY.md).

### Fixed (low)
- Stripe signature: digits-only timestamp, several `v1` signatures accepted; webhook requires `status === "succeeded"` and
  `amount_received` equal to the order total (unit).
- Client `x-request-id` accepted only if it matches `^[\w-]{1,64}$` (unit).
- `vite preview` proxies `/api`, and the e2e health check goes through it (real run).
- CI scanners: gitleaks and osv-scanner as CLIs in their images, semgrep in the `semgrep/semgrep` container, trivy
  `ignore-unfixed: true` (real run).

### Tests
- 30 -> 64 unit and API tests (`npx vitest run`); integration tests: 3 -> 10 (CI only).

## [0.5.0] - 2026-10-21
### Fixed (independent review, round 4)
- Webhook event record, amount and currency check, state change, audit and outbox now commit in one transaction (rollback and retry unit-tested against an in-memory stand-in; the PostgreSQL integration test was added in 0.6.0 and runs in CI).
- Payments with a different amount or currency do not mark the order paid; the mismatch is audited (unit-tested against an in-memory stand-in).
- Sessions have a 12-hour absolute lifetime from sign-in even when rotated (tested).

## [0.4.1] - 2026-10-21
### Fixed (independent review, round 4)
- Integration tests were excluded by vitest.config.ts (`test:int` found no files); they now run with INTEGRATION=1.
- Fake payments webhook (unsigned) closed when NODE_ENV=production; proxy trust limited to one hop; login limit per account from any IP (tested with rotating X-Forwarded-For); orders readable by staff roles only.

## [0.4.0] - 2026-10-21
### Added (independent review, round 3)
- Authentication: Argon2id, signed sessions with rotation, `POST /auth/login`, `/auth/logout`, `GET /auth/me`; login rate limit per IP and email; no user enumeration.
- Authorization: role guard and tenant-scoped reads (`GET /orders/:id` returns 404 across tenants); idempotency keys scoped by tenant.
- Payments webhook route with signature check, dedupe and race-safe transition to paid; order state machine.
- Repository layer for users and orders.
- 21 unit and API tests (in-memory Prisma) with coverage 87/82/86 and 100 % on money, session and state logic; integration tests against PostgreSQL in CI.

## [0.3.0] - 2026-10-21
### Fixed (independent review, round 2)
- Initial SQL migration (validated on PostgreSQL via PGlite: 8 tables, indexes, foreign keys) with migration_lock and a rollback plan; CI checks migrations exist.
- Outbox claims rows with FOR UPDATE SKIP LOCKED and lockedUntil (a second worker gets zero rows, verified), exponential backoff, non-overlapping loop.
- /api/health returns 503 when the database is down.
- Order totals guarded against the 32-bit minor-unit column.
- README, ARCHITECTURE, runbook, ADR and PR template describe only what exists; roadmap items labeled (N52).
- IAM policy and CODEOWNERS notes; approvals in CLAUDE.md no longer imply a single grouped approval per session.

## [0.2.0] - 2026-10-21
### Fixed (independent review)
- deploy.sh carries over the ACTIVE deployment environment (Lightsail replaces the whole deployment).
- Stripe webhook signature verification with 300 s tolerance; live mode refuses test keys; tests added.
- Adapter selection throws instead of silently returning fake adapters outside fake mode; test added.
- Validation errors return 4xx with code and requestId; API serves the web build with SPA fallback.
- Node 22 LTS image and CI; .dockerignore; lightsailctl installed in deploy jobs; nightly schedule for ZAP.
- Workspace packages build to dist with a development export condition; coverage thresholds as a ratchet.
- SECURITY.md separates what is implemented from roadmap (N52).

## [0.1.0] - 2026-10-21
### Added
- Template: API (Fastify, zod, Prisma, outbox, audit log, idempotency), web (React, Vite, Tailwind), integrations adapters, CI with security scanners, Lightsail deploy scripts, docs.
