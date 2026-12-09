import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  BILLING_HANDOFF_TTL_MS,
  createBillingHandoff,
  hashBillingHandoffToken,
} from "../lib/subscriptions/billing-handoff";
import {
  fingerprintCheckoutIntent,
  fingerprintCheckoutRequest,
  hashCheckoutIdempotencyKey,
} from "../lib/subscriptions/checkout-idempotency";
import { getSubscriptionPortalHandoffUrl } from "../lib/subscriptions/portal-url";
import {
  getHandoffReturnUrl,
  withHandoffReturnOrigin,
} from "../lib/subscriptions/handoff-navigation";

test("billing handoff targets the configured central origin outside the authenticated layout", (t) => {
  const previous = process.env.SUBSCRIPTION_PORTAL_URL;
  const previousNodeEnv = process.env.NODE_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env.SUBSCRIPTION_PORTAL_URL;
    else process.env.SUBSCRIPTION_PORTAL_URL = previous;
    if (previousNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: previousNodeEnv });
  });
  process.env.SUBSCRIPTION_PORTAL_URL = "http://localhost:3000";
  const url = new URL(getSubscriptionPortalHandoffUrl("test-token"));
  assert.equal(url.origin, "http://localhost:3000");
  assert.equal(url.pathname, "/billing-handoff");
  assert.equal(url.hash, "#handoff=test-token");
  assert.equal(url.search, "");
  Object.assign(process.env, { NODE_ENV: "production" });
  process.env.SUBSCRIPTION_PORTAL_URL = "https://example.invalid";
  assert.throws(() => getSubscriptionPortalHandoffUrl("test-token"), /not an allowed/);
  process.env.SUBSCRIPTION_PORTAL_URL = "http://ssterp.in";
  assert.throws(() => getSubscriptionPortalHandoffUrl("test-token"), /not an allowed/);
});

test("billing handoff tokens are hashed, high entropy, expiring, and reject tampering", () => {
  const now = new Date("2026-12-07T12:00:00.000Z");
  const handoff = createBillingHandoff(now);

  assert.match(handoff.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(handoff.tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(handoff.expiresAt.getTime() - now.getTime(), BILLING_HANDOFF_TTL_MS);
  assert.equal(hashBillingHandoffToken(handoff.token), handoff.tokenHash);
  assert.notEqual(hashBillingHandoffToken(`${handoff.token.slice(0, -1)}x`), handoff.tokenHash);
  assert.equal(hashBillingHandoffToken("not-a-token"), null);
});

test("billing handoff retry returns to the originating portal without allowing external redirects", () => {
  const handoff = withHandoffReturnOrigin(
    "http://localhost:3000/billing-handoff#handoff=token",
    "http://localhost:3001",
  );
  const fragment = new URL(handoff).hash;
  assert.equal(new URLSearchParams(fragment.slice(1)).get("handoff"), "token");
  assert.equal(getHandoffReturnUrl(fragment, "http://localhost:3000"), "http://localhost:3001/admin/subscriptions");
  assert.equal(
    getHandoffReturnUrl("#return=https%3A%2F%2Fschool.ssterp.in", "https://ssterp.in"),
    "https://school.ssterp.in/admin/subscriptions",
  );
  for (const origin of ["https://ssterp.in.attacker.test", "https://attacker.test", "https://ssterp.in:8443", "http://school.ssterp.in"]) {
    const unsafe = `#return=${encodeURIComponent(origin)}`;
    assert.equal(getHandoffReturnUrl(unsafe, "https://ssterp.in"), "/admin/subscriptions");
  }
  assert.equal(getHandoffReturnUrl("#return=http%3A%2F%2Flocalhost%3A3001", "https://ssterp.in"), "/admin/subscriptions");
});

test("checkout idempotency is institution-scoped and fingerprints material request changes", () => {
  const checkout = {
    institutionId: "11111111-1111-4111-8111-111111111111",
    planId: "22222222-2222-4222-8222-222222222222",
    renewalSubscriptionId: null,
    amountMinor: 12500,
    currency: "INR",
    billingCycle: "YEARLY",
    customCycleDays: null,
  };
  const key = "33333333-3333-4333-8333-333333333333";

  assert.equal(
    hashCheckoutIdempotencyKey(checkout.institutionId, key),
    hashCheckoutIdempotencyKey(checkout.institutionId, key),
  );
  assert.notEqual(
    hashCheckoutIdempotencyKey(checkout.institutionId, key),
    hashCheckoutIdempotencyKey("44444444-4444-4444-8444-444444444444", key),
  );
  assert.notEqual(
    fingerprintCheckoutRequest(checkout),
    fingerprintCheckoutRequest({ ...checkout, amountMinor: 15000 }),
  );
  assert.notEqual(
    fingerprintCheckoutIntent({ planId: checkout.planId, renewalSubscriptionId: null }),
    fingerprintCheckoutIntent({
      planId: checkout.planId,
      renewalSubscriptionId: "55555555-5555-4555-8555-555555555555",
    }),
  );
});

test("the additive billing migration preserves existing billing rows and enforces replay, tenant, and active-intent constraints", async (t) => {
  const pg = new PGlite();
  t.after(async () => pg.close());

  await pg.exec(`
    CREATE TABLE "Invoice" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "invoiceNumber" TEXT NOT NULL UNIQUE
    );
    CREATE TABLE "Payment" (
      "id" UUID PRIMARY KEY,
      "providerOrderId" TEXT UNIQUE,
      "amount" NUMERIC NOT NULL
    );
    CREATE TABLE "FeeInvoice" ("id" UUID PRIMARY KEY, "amount" NUMERIC NOT NULL);
    CREATE TABLE "FeePayment" ("id" UUID PRIMARY KEY, "invoiceId" UUID NOT NULL);

    INSERT INTO "Invoice" VALUES
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'KEEP-INV-1'),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', 'KEEP-INV-2'),
      ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '22222222-2222-4222-8222-222222222222', 'KEEP-INV-3');
    INSERT INTO "Payment" VALUES
      ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'order_existing_1', 42.00);
    INSERT INTO "FeeInvoice" VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 100.00);
    INSERT INTO "FeePayment" VALUES
      ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
  `);

  const migration = await readFile(
    resolve(
      process.cwd(),
      "prisma",
      "migrations",
      "20261207_subscription_billing_handoff_checkout_idempotency",
      "migration.sql",
    ),
    "utf8",
  );
  await pg.exec(migration);

  const preserved = await pg.query<{
    invoices: string;
    payments: string;
    feeInvoices: string;
    feePayments: string;
    orderId: string;
  }>(`
    SELECT
      (SELECT COUNT(*)::text FROM "Invoice") AS invoices,
      (SELECT COUNT(*)::text FROM "Payment") AS payments,
      (SELECT COUNT(*)::text FROM "FeeInvoice") AS "feeInvoices",
      (SELECT COUNT(*)::text FROM "FeePayment") AS "feePayments",
      (SELECT "providerOrderId" FROM "Payment" LIMIT 1) AS "orderId"
  `);
  assert.deepEqual(preserved.rows[0], {
    invoices: "3",
    payments: "1",
    feeInvoices: "1",
    feePayments: "1",
    orderId: "order_existing_1",
  });

  const expiresAt = "2099-12-31T23:59:59.000Z";
  await pg.query(
    `INSERT INTO "BillingHandoff" ("id", "tokenHash", "userId", "institutionId", "passwordSignature", "expiresAt")
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      "99999999-9999-4999-8999-999999999999",
      "a".repeat(64),
      "legacy-user",
      "legacy-institution",
      "b".repeat(64),
      expiresAt,
    ],
  );
  const consume = () => pg.query(
    `UPDATE "BillingHandoff" SET "consumedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
     WHERE "tokenHash" = $1 AND "consumedAt" IS NULL
       AND "expiresAt" > CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
     RETURNING "id"`,
    ["a".repeat(64)],
  );
  const consumption = await Promise.all([consume(), consume()]);
  assert.equal(consumption.reduce((count, result) => count + result.rows.length, 0), 1);

  await pg.query(
    `INSERT INTO "BillingHandoff" ("id", "tokenHash", "userId", "institutionId", "passwordSignature", "expiresAt")
     VALUES ($1, $2, $3, $4, $5, TIMESTAMP '2000-01-01 00:00:00')`,
    [
      "15151515-1515-4515-8515-151515151515",
      "c".repeat(64),
      "legacy-user",
      "legacy-institution",
      "d".repeat(64),
    ],
  );
  const expired = await pg.query(
    `UPDATE "BillingHandoff" SET "consumedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
     WHERE "tokenHash" = $1 AND "consumedAt" IS NULL
       AND "expiresAt" > CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
     RETURNING "id"`,
    ["c".repeat(64)],
  );
  assert.equal(expired.rows.length, 0);

  const insertRequest = (args: {
    id: string;
    institutionId: string;
    idempotencyKeyHash: string;
    intentHash: string;
    invoiceId: string;
  }) => pg.query(
    `INSERT INTO "SubscriptionCheckoutRequest"
      ("id", "institutionId", "requestedByUserId", "idempotencyKeyHash", "requestHash", "intentHash",
       "status", "invoiceId", "updatedAt")
     VALUES ($1, $2, 'user', $3, 'request-hash', $4, 'READY', $5, CURRENT_TIMESTAMP)`,
    [args.id, args.institutionId, args.idempotencyKeyHash, args.intentHash, args.invoiceId],
  );
  const competing = await Promise.allSettled([
    insertRequest({
      id: "12121212-1212-4212-8212-121212121212",
      institutionId: "11111111-1111-4111-8111-111111111111",
      idempotencyKeyHash: "1".repeat(64),
      intentHash: "intent-same",
      invoiceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    }),
    insertRequest({
      id: "13131313-1313-4313-8313-131313131313",
      institutionId: "11111111-1111-4111-8111-111111111111",
      idempotencyKeyHash: "2".repeat(64),
      intentHash: "intent-same",
      invoiceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    }),
  ]);
  assert.equal(competing.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(competing.filter((result) => result.status === "rejected").length, 1);

  await assert.rejects(insertRequest({
    id: "14141414-1414-4414-8414-141414141414",
    institutionId: "22222222-2222-4222-8222-222222222222",
    idempotencyKeyHash: "3".repeat(64),
    intentHash: "intent-tenant-mismatch",
    invoiceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  }));
});
