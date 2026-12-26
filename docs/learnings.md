# Learnings

What this project taught us. General items go to the kit (Módulo L) by PR at phase close.

- 2026-10-21: template created.
- 2026-10-21 (v0.6.0): tests against an in-memory Prisma stand-in cannot prove database semantics (unique violations, rollback); keep a PostgreSQL integration test for every transactional guarantee and say which kind of test backs each claim in the docs.
- 2026-10-21 (v0.6.0): a scheduled workflow also runs with `github.ref == refs/heads/main`; gate deploys on `github.event_name == 'push'`.
- 2026-10-21 (v0.6.0): login limits keyed only by account let an attacker lock a user out; key by account + IP and keep a global per-IP limit.
- 2026-10-22 (v0.7.0): a test double that returns live row references hides bugs real Prisma would show (a service read `sessionVersion` after its own increment). Test doubles must copy on read.
- 2026-10-22 (v0.7.0): a per-account daily cap that counts successful attempts locks out heavy legitimate users; count failures for the long window, every attempt for the short one.
- 2026-10-22 (v0.7.0): self-service endpoints must never accept prices from the client; bind the Idempotency-Key to the client body before pricing so retries replay after a price change.
- 2026-10-22 (v0.7.0): a sandbox mode for a messaging provider must not reach real people; rewrite recipients to the provider's test inbox.
- 2026-12-26: E2E projects that share seeded accounts cannot run in parallel when sign-out revokes every session of the user; give each project its own accounts and its own client address, and keep one project on the owner account.
- 2026-12-26: the six E2E tests of one viewport send 26 API requests (7 of them `/api/health`, one per page load); the customer flow alone (login, catalog, order, checkout, My orders, reload, sign-out) is about 10. Four viewports on one address make 104 in about 20 s, over the global limit of 100 per minute per address (CI runs 51932500558 and 51933360912). Before production, size `RATE_LIMIT_MAX` from real traffic: about ten complete flows per minute fit behind one shared address today.
- 2026-12-26, OPEN: the staff E2E at 390 px (WebKit) fails axe `color-contrast (1)` on the 2FA enrollment screen on the first try now and then in CI and passes on retry (nightly 51558025907, PR run 51933831195). Element unknown: the report did not name it. Not reproduced locally in 20 runs without reduced motion, nor by sampling axe 14 times right after the click. Mitigation on a hypothesis (a `transition-colors` element sampled mid-transition): the E2E now runs with reduced motion, verified to take effect (`matchMedia` true, transition 0.00001 s). If it comes back, the test output names the selector and CI shows an "E2E flaky" warning: check that element's real contrast before anything else.
- Pending, record after the first real run: IAM tag conditions per Lightsail action, Prisma engine in the alpine image, Redis address inside the Lightsail service, OIDC trust policy.

