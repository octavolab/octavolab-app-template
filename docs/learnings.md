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
- Pending, record after the first real run: IAM tag conditions per Lightsail action, Prisma engine in the alpine image, Redis address inside the Lightsail service, OIDC trust policy.

