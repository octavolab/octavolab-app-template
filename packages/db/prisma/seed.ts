import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
const prisma = new PrismaClient();
async function main() {
  const tenant = await prisma.tenant.upsert({ where: { id: "demo" }, update: {}, create: { id: "demo", name: "Demo tenant" } });
  await prisma.user.upsert({ where: { email: "admin@example.com" }, update: {},
    create: { email: "admin@example.com", passwordHash: await argon2.hash(process.env.SEED_ADMIN_PASSWORD || (() => { throw new Error("set SEED_ADMIN_PASSWORD"); })()), role: "owner", tenantId: tenant.id } });
  // Demo customer for self-service and E2E: created only when SEED_CUSTOMER_PASSWORD is set (never a default password).
  if (process.env.SEED_CUSTOMER_PASSWORD) {
    await prisma.user.upsert({ where: { email: "customer@example.com" }, update: {},
      create: { email: "customer@example.com", passwordHash: await argon2.hash(process.env.SEED_CUSTOMER_PASSWORD), role: "customer", tenantId: tenant.id } });
  }
  // E2E accounts: one customer and one staff user (admin) per Playwright viewport, so the four projects never share a
  // session and can run in parallel (sign-out revokes every session of the user). Only with SEED_E2E_ACCOUNTS=1, never
  // in production; passwords are the two SEED_* values of this run. Keep the widths in sync with playwright.config.ts.
  if (process.env.SEED_E2E_ACCOUNTS === "1") {
    if (process.env.NODE_ENV === "production") throw new Error("SEED_E2E_ACCOUNTS is for CI and local E2E only");
    if (!process.env.SEED_CUSTOMER_PASSWORD) throw new Error("SEED_E2E_ACCOUNTS needs SEED_CUSTOMER_PASSWORD");
    const hashes = { customer: await argon2.hash(process.env.SEED_CUSTOMER_PASSWORD), staff: await argon2.hash(process.env.SEED_ADMIN_PASSWORD!) };
    for (const width of [390, 768, 1024, 1440]) {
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
