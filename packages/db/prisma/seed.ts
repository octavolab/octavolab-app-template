import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
const prisma = new PrismaClient();
async function main() {
  // Checked before anything is written (CI asserts both refusals, see the E2E step in ci.yml).
  const e2eAccounts = process.env.SEED_E2E_ACCOUNTS === "1";
  if (e2eAccounts) {
    const dbHost = new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname;
    if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(dbHost)) {
      throw new Error("SEED_E2E_ACCOUNTS is for CI and local E2E only (database on localhost, NODE_ENV not production)");
    }
    if (!process.env.SEED_CUSTOMER_PASSWORD) throw new Error("SEED_E2E_ACCOUNTS needs SEED_CUSTOMER_PASSWORD");
  }
  const tenant = await prisma.tenant.upsert({ where: { id: "demo" }, update: {}, create: { id: "demo", name: "Demo tenant" } });
  await prisma.user.upsert({ where: { email: "admin@example.com" }, update: {},
    create: { email: "admin@example.com", passwordHash: await argon2.hash(process.env.SEED_ADMIN_PASSWORD || (() => { throw new Error("set SEED_ADMIN_PASSWORD"); })()), role: "owner", tenantId: tenant.id } });
  // Demo customer for self-service and E2E: created only when SEED_CUSTOMER_PASSWORD is set (never a default password).
  if (process.env.SEED_CUSTOMER_PASSWORD) {
    await prisma.user.upsert({ where: { email: "customer@example.com" }, update: {},
      create: { email: "customer@example.com", passwordHash: await argon2.hash(process.env.SEED_CUSTOMER_PASSWORD), role: "customer", tenantId: tenant.id } });
  }
  // E2E accounts for the viewports that do not use the two demo accounts above (e2e/app.spec.ts): one customer and one
  // staff user (admin) per width, so the Playwright projects never share a session and can run in parallel (sign-out
  // revokes every session of the user). Only with SEED_E2E_ACCOUNTS=1, and only against a database on this machine:
  // refused when NODE_ENV=production or when DATABASE_URL points anywhere but localhost, so a laptop holding a staging
  // URL cannot create them there. No deploy script runs the seed. Passwords are the two SEED_* values of this run.
  // Keep the widths in sync with ACCOUNTS in e2e/app.spec.ts.
  if (e2eAccounts) {
    const hashes = { customer: await argon2.hash(process.env.SEED_CUSTOMER_PASSWORD!), staff: await argon2.hash(process.env.SEED_ADMIN_PASSWORD!) };
    for (const width of [390, 768, 1024]) {
      for (const [kind, role] of [["customer", "customer"], ["staff", "admin"]] as const) {
        const email = `e2e-${kind}-${width}@example.com`;
        await prisma.user.upsert({ where: { email }, update: {}, create: { email, passwordHash: hashes[kind], role, tenantId: tenant.id } });
      }
    }
  }
  // Demo price list for customer self-service (POST /api/v1/me/orders); prices in minor units. Edit with PUT /api/v1/products/:sku.
  for (const p of [{ sku: "DEMO-BOX-S", name: "Small box", unitAmount: 1500 }, { sku: "DEMO-BOX-L", name: "Large box", unitAmount: 3900 }]) {
    await prisma.product.upsert({ where: { tenantId_sku: { tenantId: tenant.id, sku: p.sku } }, update: {}, create: { ...p, currency: "GBP", tenantId: tenant.id } });
  }
}
main().finally(() => prisma.$disconnect());
