import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken, verifyToken } from "../lib/auth/jwt";
import { PaymentGatewayService } from "../lib/services/payment-gateway.service";
import {
  BillingIntegrationError,
  verifyWebhookSignature,
} from "../lib/billing/razorpay";
import { createAndPersistOrder } from "../lib/billing/order-persistence";
import {
  markSubscriptionPaymentFailed,
  settleCapturedSubscriptionPayment,
  settleCapturedSubscriptionPaymentInTransaction,
} from "../lib/billing/subscription-settlement";
import { FREE_TRIAL_PLAN_CODE } from "../lib/billing/subscription-period";
import { createBillingHandoff, hashBillingHandoffToken } from "../lib/subscriptions/billing-handoff";
import { activatePaidSubscription } from "../lib/services/subscription.service";
import { POST as orderPost } from "../app/api/admin/subscriptions/order/route";
import { POST as verifyPost } from "../app/api/admin/subscriptions/verify/route";
import { POST as issueBillingHandoffPost } from "../app/api/subscription/handoff/route";
import { POST as consumeBillingHandoffPost } from "../app/api/subscription/handoff/consume/route";
import { POST as webhookPost } from "../app/api/webhooks/razorpay/route";
import { GET as subscriptionGet } from "../app/api/subscription/route";
import {
  canBeginSubscriptionCheckout,
  resolveCheckoutScriptReadyState,
} from "../lib/billing/subscription-checkout";

const TEST_KEYS = {
  keyId: "rzp_test_sec_audit_123",
  keySecret: "sec_audit_key_secret_987",
  webhookSecret: "sec_audit_webhook_secret_654",
  jwtSecret: "sec_audit_test_jwt_secret_minimum_32_chars_long",
};

function setTestRazorpayEnv() {
  process.env.RAZORPAY_KEY_ID = TEST_KEYS.keyId;
  process.env.RAZORPAY_KEY_SECRET = TEST_KEYS.keySecret;
  process.env.RAZORPAY_WEBHOOK_SECRET = TEST_KEYS.webhookSecret;
  process.env.JWT_SECRET = TEST_KEYS.jwtSecret;
}

function signCheckout(orderId: string, paymentId: string) {
  return createHmac("sha256", TEST_KEYS.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

function signWebhook(rawBody: string, secret = TEST_KEYS.webhookSecret) {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

function isPrismaSqlObject(arg: unknown): arg is { strings: readonly string[]; values: readonly unknown[] } {
  return Boolean(
    arg &&
      typeof arg === "object" &&
      Array.isArray((arg as { strings?: unknown }).strings) &&
      Array.isArray((arg as { values?: unknown }).values),
  );
}

function buildParameterizedSql(strings: readonly string[], values: readonly unknown[]) {
  let sql = strings[0] ?? "";
  for (let i = 0; i < values.length; i += 1) {
    sql += `$${i + 1}${strings[i + 1] ?? ""}`;
  }
  const params = values.map((v) => (v instanceof Date ? v.toISOString() : v));
  return { sql, params };
}

type QueryRunner = {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: T[]; rowCount?: number; affectedRows?: number }>;
};

async function createPGliteHarness() {
  const pg = new PGlite();

  await pg.exec(`
    CREATE TABLE "PlatformSetting" (
      "key" TEXT NOT NULL PRIMARY KEY,
      "value" JSONB NOT NULL,
      "description" TEXT,
      "updatedById" UUID,
      "updatedAt" TIMESTAMP(3) NOT NULL
    );

    CREATE TABLE "Institution" (
      "id" UUID PRIMARY KEY,
      "name" TEXT NOT NULL,
      "type" TEXT NOT NULL DEFAULT 'COLLEGE',
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "archivedAt" TIMESTAMPTZ
    );

    CREATE TABLE institutions (
      id UUID PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      "isActive" BOOLEAN NOT NULL DEFAULT true
    );

    CREATE TABLE "users" (
      "id" UUID PRIMARY KEY,
      "email" TEXT NOT NULL,
      "passwordHash" TEXT NOT NULL DEFAULT 'hash',
      "role" TEXT NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "institutionId" UUID,
      "passwordChangedAt" TIMESTAMPTZ,
      "mustChangePassword" BOOLEAN NOT NULL DEFAULT false
    );

    CREATE TABLE "institution_memberships" (
      "id" UUID PRIMARY KEY,
      "userId" UUID NOT NULL,
      "email" TEXT NOT NULL,
      "institutionId" UUID NOT NULL,
      "role" TEXT NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true
    );

    CREATE TABLE "SubscriptionPlan" (
      "id" UUID PRIMARY KEY,
      "code" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "description" TEXT,
      "billingCycle" TEXT NOT NULL,
      "customCycleDays" INTEGER,
      "price" DOUBLE PRECISION NOT NULL,
      "currency" TEXT NOT NULL DEFAULT 'INR',
      "institutionTypes" TEXT[] NOT NULL DEFAULT '{}',
      "studentLimit" INTEGER,
      "storageLimitMb" INTEGER,
      "features" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "archivedAt" TIMESTAMPTZ
    );

    CREATE TABLE "InstitutionSubscription" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL REFERENCES "Institution"("id"),
      "planId" UUID NOT NULL REFERENCES "SubscriptionPlan"("id"),
      "status" TEXT NOT NULL,
      "startsAt" TIMESTAMPTZ NOT NULL,
      "endsAt" TIMESTAMPTZ,
      "renewsAt" TIMESTAMPTZ,
      "cancelledAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE "SubscriptionEvent" (
      "id" UUID PRIMARY KEY,
      "subscriptionId" UUID NOT NULL REFERENCES "InstitutionSubscription"("id"),
      "action" TEXT NOT NULL,
      "details" JSONB,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE "Invoice" (
      "id" UUID PRIMARY KEY,
      "invoiceNumber" TEXT NOT NULL UNIQUE,
      "institutionId" UUID NOT NULL REFERENCES "Institution"("id"),
      "subscriptionId" UUID,
      "description" TEXT,
      "currency" TEXT NOT NULL DEFAULT 'INR',
      "subtotal" DOUBLE PRECISION NOT NULL,
      "tax" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "total" DOUBLE PRECISION NOT NULL,
      "status" TEXT NOT NULL,
      "issuedAt" TIMESTAMPTZ NOT NULL,
      "paidAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX "Invoice_id_institutionId_key" ON "Invoice"("id", "institutionId");

    CREATE TABLE "SubscriptionCheckoutRequest" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "requestedByUserId" TEXT NOT NULL,
      "idempotencyKeyHash" VARCHAR(64) NOT NULL,
      "requestHash" VARCHAR(64) NOT NULL,
      "intentHash" VARCHAR(64) NOT NULL,
      "status" VARCHAR(32) NOT NULL DEFAULT 'READY',
      "invoiceId" UUID NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "SubscriptionCheckoutRequest_status_check"
        CHECK ("status" IN ('READY', 'ORDER_CREATING', 'ORDER_CREATED', 'OUTCOME_UNKNOWN', 'COMPLETED', 'FAILED')),
      CONSTRAINT "SubscriptionCheckoutRequest_invoice_fk"
        FOREIGN KEY ("invoiceId", "institutionId")
        REFERENCES "Invoice"("id", "institutionId")
    );
    CREATE UNIQUE INDEX "sc_checkout_inst_key"
      ON "SubscriptionCheckoutRequest"("institutionId", "idempotencyKeyHash");
    CREATE UNIQUE INDEX "sc_checkout_invoice_inst_key"
      ON "SubscriptionCheckoutRequest"("invoiceId", "institutionId");
    CREATE UNIQUE INDEX "SubscriptionCheckoutRequest_active_intent_key"
      ON "SubscriptionCheckoutRequest"("institutionId", "intentHash")
      WHERE "status" IN ('READY', 'ORDER_CREATING', 'ORDER_CREATED', 'OUTCOME_UNKNOWN');

    CREATE TABLE "Payment" (
      "id" UUID PRIMARY KEY,
      "invoiceId" UUID NOT NULL REFERENCES "Invoice"("id"),
      "amount" DOUBLE PRECISION NOT NULL,
      "currency" TEXT NOT NULL DEFAULT 'INR',
      "provider" TEXT NOT NULL,
      "providerOrderId" TEXT UNIQUE,
      "providerReference" TEXT,
      "status" TEXT NOT NULL,
      "failureReason" TEXT,
      "metadata" JSONB,
      "paidAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE fee_payments (
      id UUID PRIMARY KEY,
      "gatewayOrderId" TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING'
    );

    CREATE TABLE "BillingHandoff" (
      "id" UUID PRIMARY KEY,
      "tokenHash" VARCHAR(64) NOT NULL UNIQUE,
      "userId" TEXT NOT NULL,
      "institutionId" TEXT NOT NULL,
      "passwordSignature" VARCHAR(64) NOT NULL,
      "expiresAt" TIMESTAMP(3) NOT NULL,
      "consumedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  async function loadCheckoutRequest(runner: QueryRunner, row: Record<string, unknown>) {
    const invoiceResult = await runner.query<{
      id: string;
      invoiceNumber: string;
      description: string | null;
      total: number;
      currency: string;
      status: string;
    }>(
      `SELECT "id", "invoiceNumber", "description", "total", "currency", "status"
       FROM "Invoice" WHERE "id" = $1::uuid LIMIT 1`,
      [row.invoiceId],
    );
    const invoice = invoiceResult.rows[0];
    if (!invoice) return null;
    const paymentsResult = await runner.query<{
      id: string;
      amount: number;
      currency: string;
      provider: string;
      status: string;
      providerOrderId: string | null;
    }>(
      `SELECT "id", "amount", "currency", "provider", "status", "providerOrderId"
       FROM "Payment" WHERE "invoiceId" = $1::uuid AND "provider" = 'RAZORPAY_TEST'
       LIMIT 2`,
      [row.invoiceId],
    );
    return {
      ...row,
      id: String(row.id),
      invoiceId: String(row.invoiceId),
      requestHash: String(row.requestHash),
      status: String(row.status),
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt : new Date(String(row.updatedAt)),
      invoice: { ...invoice, payments: paymentsResult.rows },
    };
  }

  function createDelegates(runner: QueryRunner) {
    return {
      $queryRaw: async (stringsOrSql: TemplateStringsArray | { strings: readonly string[]; values: readonly unknown[] }, ...values: unknown[]) => {
        const compiled = isPrismaSqlObject(stringsOrSql)
          ? buildParameterizedSql(stringsOrSql.strings, stringsOrSql.values)
          : buildParameterizedSql(stringsOrSql, values);
        const res = await runner.query(compiled.sql, compiled.params);
        return res.rows;
      },
      platformInstitution: {
        findFirst: async (args: { where: Record<string, unknown> }) => {
          const res = await runner.query<{ id: string; type: string }>(
            `SELECT "id", "type" FROM "Institution"
             WHERE "id" = $1::uuid AND "archivedAt" IS NULL AND "status" <> 'SUSPENDED'
             LIMIT 1`,
            [args.where.id],
          );
          return res.rows[0] ?? null;
        },
        findUnique: async (args: { where: Record<string, unknown> }) => {
          const res = await runner.query<{ id: string; name: string; type: string; status: string }>(
            `SELECT "id", "name", "type", "status" FROM "Institution" WHERE "id" = $1::uuid LIMIT 1`,
            [args.where.id],
          );
          return res.rows[0] ?? null;
        },
      },
      institution: {
        findUnique: async (args: { where: { id: string } }) => {
          const res = await runner.query<{ name: string }>(
            `SELECT "name" FROM "Institution" WHERE "id" = $1::uuid LIMIT 1`,
            [args.where.id],
          );
          return res.rows[0] ? { ...res.rows[0], code: null, slug: null } : null;
        },
      },
      billingHandoff: {
        deleteMany: async (args: { where: { expiresAt: { lt: Date } } }) => {
          const result = await runner.query(
            `DELETE FROM "BillingHandoff" WHERE "expiresAt" < $1::timestamp`,
            [args.where.expiresAt.lt.toISOString()],
          );
          return { count: result.affectedRows ?? result.rowCount ?? 0 };
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const data = args.data;
          const id = randomUUID();
          await runner.query(
            `INSERT INTO "BillingHandoff"
              ("id", "tokenHash", "userId", "institutionId", "passwordSignature", "expiresAt")
             VALUES ($1::uuid, $2, $3, $4, $5, $6::timestamp)`,
            [
              id,
              data.tokenHash,
              data.userId,
              data.institutionId,
              data.passwordSignature,
              (data.expiresAt as Date).toISOString(),
            ],
          );
          return { id };
        },
      },
      user: {
        findUnique: async (args: { where: { id: string } }) => {
          const res = await runner.query<{
            id: string;
            email: string;
            passwordHash: string;
            role: string;
            isActive: boolean;
            status: string;
            institutionId: string | null;
            passwordChangedAt: string | null;
            mustChangePassword: boolean;
          }>(`SELECT * FROM "users" WHERE "id" = $1::uuid LIMIT 1`, [args.where.id]);
          const row = res.rows[0];
          if (!row) return null;
          return {
            ...row,
            passwordChangedAt: row.passwordChangedAt ? new Date(row.passwordChangedAt) : null,
          };
        },
      },
      platformUser: {
        findMany: async (args: { where?: { email?: { equals?: string } | string } }) => {
          const email =
            typeof args.where?.email === "string"
              ? args.where.email
              : args.where?.email?.equals ?? "";
          const res = await runner.query<{ id: string }>(
            `SELECT "id" FROM "users" WHERE LOWER("email") = LOWER($1) LIMIT 2`,
            [email],
          );
          return res.rows;
        },
      },
      institutionMembership: {
        findMany: async (args: { where: { email: string; isActive?: boolean } }) => {
          const res = await runner.query<{ id: string; institutionId: string; role: string; isActive: boolean }>(
            `SELECT "id", "institutionId", "role", "isActive"
             FROM "institution_memberships"
             WHERE LOWER("email") = LOWER($1) AND "isActive" = true`,
            [args.where.email],
          );
          return res.rows;
        },
        findFirst: async (args: { where: { userId?: string; email?: string; institutionId: string } }) => {
          if (args.where.userId) {
            const res = await runner.query<{ id: string; institutionId: string; role: string; isActive: boolean }>(
              `SELECT "id", "institutionId", "role", "isActive"
               FROM "institution_memberships"
               WHERE "userId" = $1::uuid AND "institutionId" = $2::uuid AND "isActive" = true
               LIMIT 1`,
              [args.where.userId, args.where.institutionId],
            );
            return res.rows[0] ?? null;
          }
          const res = await runner.query<{ id: string; institutionId: string; role: string; isActive: boolean }>(
            `SELECT "id", "institutionId", "role", "isActive"
             FROM "institution_memberships"
             WHERE LOWER("email") = LOWER($1) AND "institutionId" = $2::uuid AND "isActive" = true
             LIMIT 1`,
            [args.where.email ?? "", args.where.institutionId],
          );
          return res.rows[0] ?? null;
        },
      },
      userRoleAssignment: {
        findMany: async () => [],
      },
      subscriptionPlan: {
        findFirst: async (args: { where: { id?: string; isActive?: boolean; archivedAt?: null } }) => {
          const res = await runner.query<{
            id: string;
            code: string;
            name: string;
            billingCycle: string;
            customCycleDays: number | null;
            price: number;
            currency: string;
            institutionTypes: string[];
          }>(
            `SELECT "id", "code", "name", "billingCycle", "customCycleDays", "price", "currency", "institutionTypes"
             FROM "SubscriptionPlan"
             WHERE "id" = $1::uuid AND "isActive" = true AND "archivedAt" IS NULL
             LIMIT 1`,
            [args.where.id],
          );
          return res.rows[0] ?? null;
        },
        findUnique: async (args: { where: { id: string } }) => {
          const res = await runner.query<{
            id: string;
            code: string;
            name: string;
            billingCycle: string;
            customCycleDays: number | null;
            price: number;
            currency: string;
          }>(
            `SELECT "id", "code", "name", "billingCycle", "customCycleDays", "price", "currency"
             FROM "SubscriptionPlan" WHERE "id" = $1::uuid LIMIT 1`,
            [args.where.id],
          );
          return res.rows[0] ?? null;
        },
        findMany: async () => {
          const res = await runner.query(
            `SELECT * FROM "SubscriptionPlan" WHERE "isActive" = true AND "archivedAt" IS NULL ORDER BY "price" ASC`,
          );
          return res.rows;
        },
      },
      institutionSubscription: {
        findFirst: async (args: { where: Record<string, unknown> }) => {
          const where = args.where;
          if (typeof where.id === "string") {
            const allowedStatuses = (where.status as { in?: string[] } | undefined)?.in ?? ["ACTIVE", "EXPIRED", "PAST_DUE"];
            const res = await runner.query<{ id: string; startsAt: string; endsAt: string | null }>(
              `SELECT "id", "startsAt", "endsAt"
               FROM "InstitutionSubscription"
               WHERE "id" = $1::uuid AND "institutionId" = $2::uuid AND "planId" = $3::uuid
                 AND "status" = ANY($4::text[])
                 ${where.endsAt ? `AND "endsAt" IS NOT NULL` : ""}
               LIMIT 1`,
              [where.id, where.institutionId, where.planId, allowedStatuses],
            );
            const row = res.rows[0];
            return row
              ? { id: row.id, startsAt: new Date(row.startsAt), endsAt: row.endsAt ? new Date(row.endsAt) : null }
              : null;
          }
          if (where.id && typeof where.id === "object" && "not" in where.id) {
            const startsAt = (where.startsAt as { lt: Date }).lt;
            const endsAt = ((where.OR as Array<{ endsAt?: { gt?: Date } | null }>)[1]?.endsAt as { gt: Date }).gt;
            const res = await runner.query<{ id: string }>(
              `SELECT "id" FROM "InstitutionSubscription"
               WHERE "institutionId" = $1::uuid AND "id" <> $2::uuid
                 AND "status" = ANY($3::text[]) AND "startsAt" < $4::timestamptz
                 AND ("endsAt" IS NULL OR "endsAt" > $5::timestamptz)
               LIMIT 1`,
              [
                where.institutionId,
                (where.id as { not: string }).not,
                (where.status as { in: string[] }).in,
                startsAt.toISOString(),
                endsAt.toISOString(),
              ],
            );
            return res.rows[0] ?? null;
          }
          const res = await runner.query<{ id: string }>(
            `SELECT s."id"
             FROM "InstitutionSubscription" s
             JOIN "SubscriptionPlan" p ON p."id" = s."planId"
             WHERE s."institutionId" = $1::uuid AND (p."code" = $2 OR p."id" = $3::uuid)
             LIMIT 1`,
            [where.institutionId, FREE_TRIAL_PLAN_CODE, (where.OR as Array<{ planId?: string }>)?.[0]?.planId ?? where.institutionId],
          );
          return res.rows[0] ?? null;
        },
        findMany: async (args: { where: Record<string, unknown> }) => {
          const instId = args.where.institutionId;
          const statusObj = args.where.status as { in?: string[] } | undefined;
          const startsAtLte = (args.where.startsAt as { lte?: Date } | undefined)?.lte;
          if (statusObj?.in && startsAtLte) {
            const res = await runner.query<{ id: string; planId: string; endsAt: string | null }>(
              `SELECT "id", "planId", "endsAt"
               FROM "InstitutionSubscription"
               WHERE "institutionId" = $1::uuid
                 AND "status" = ANY($2::text[])
                 AND "startsAt" <= $3::timestamptz
                 AND ("endsAt" IS NULL OR "endsAt" > $3::timestamptz)`,
              [instId, statusObj.in, startsAtLte.toISOString()],
            );
            return res.rows.map((r) => ({ ...r, endsAt: r.endsAt ? new Date(r.endsAt) : null }));
          }
          const res = await runner.query<{
            id: string;
            institutionId: string;
            planId: string;
            status: string;
            startsAt: string;
            endsAt: string | null;
            createdAt: string;
            planCode: string;
            planName: string;
          }>(
            `SELECT s.*, p."code" as "planCode", p."name" as "planName"
             FROM "InstitutionSubscription" s
             JOIN "SubscriptionPlan" p ON p."id" = s."planId"
             WHERE s."institutionId" = $1::uuid`,
            [instId],
          );
          return res.rows.map((r) => ({
            ...r,
            startsAt: new Date(r.startsAt),
            endsAt: r.endsAt ? new Date(r.endsAt) : null,
            createdAt: new Date(r.createdAt),
            plan: { id: r.planId, code: r.planCode, name: r.planName },
          }));
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const id = randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "renewsAt")
             VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::timestamptz, $6::timestamptz, $7::timestamptz)`,
            [
              id,
              d.institutionId,
              d.planId,
              d.status,
              (d.startsAt as Date).toISOString(),
              d.endsAt ? (d.endsAt as Date).toISOString() : null,
              d.renewsAt ? (d.renewsAt as Date).toISOString() : null,
            ],
          );
          return { id };
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const d = args.data;
          if (d.status === "CANCELED") {
            await runner.query(
              `UPDATE "InstitutionSubscription" SET "status" = 'CANCELED', "cancelledAt" = $2::timestamptz WHERE "id" = $1::uuid`,
              [args.where.id, (d.cancelledAt as Date).toISOString()],
            );
          } else {
            await runner.query(
              `UPDATE "InstitutionSubscription"
               SET "status" = $2, "endsAt" = $3::timestamptz, "renewsAt" = $4::timestamptz, "cancelledAt" = NULL
               WHERE "id" = $1::uuid`,
              [
                args.where.id,
                d.status,
                (d.endsAt as Date).toISOString(),
                (d.renewsAt as Date).toISOString(),
              ],
            );
          }
          return { id: args.where.id };
        },
      },
      subscriptionEvent: {
        create: async (args: { data: { subscriptionId: string; action: string; details?: unknown } }) => {
          const id = randomUUID();
          await runner.query(
            `INSERT INTO "SubscriptionEvent" ("id", "subscriptionId", "action", "details")
             VALUES ($1::uuid, $2::uuid, $3, $4::jsonb)`,
            [id, args.data.subscriptionId, args.data.action, JSON.stringify(args.data.details ?? {})],
          );
          return { id };
        },
      },
      subscriptionCheckoutRequest: {
        findUnique: async (args: { where: Record<string, unknown> }) => {
          const composite = args.where.institutionId_idempotencyKeyHash as
            | { institutionId: string; idempotencyKeyHash: string }
            | undefined;
          if (!composite) return null;
          const res = await runner.query<Record<string, unknown>>(
            `SELECT * FROM "SubscriptionCheckoutRequest"
             WHERE "institutionId" = $1::uuid AND "idempotencyKeyHash" = $2
             LIMIT 1`,
            [composite.institutionId, composite.idempotencyKeyHash],
          );
          return res.rows[0] ? await loadCheckoutRequest(runner, res.rows[0]) : null;
        },
        findFirst: async (args: { where: Record<string, unknown> }) => {
          const where = args.where;
          const conditions: string[] = [];
          const params: unknown[] = [];
          if (where.invoiceId) {
            params.push(where.invoiceId);
            conditions.push(`"invoiceId" = $${params.length}::uuid`);
          }
          if (where.institutionId) {
            params.push(where.institutionId);
            conditions.push(`"institutionId" = $${params.length}::uuid`);
          }
          if (where.intentHash) {
            params.push(where.intentHash);
            conditions.push(`"intentHash" = $${params.length}`);
          }
          const statuses = (where.status as { in?: string[] } | undefined)?.in;
          if (statuses) {
            params.push(statuses);
            conditions.push(`"status" = ANY($${params.length}::text[])`);
          }
          const res = await runner.query<Record<string, unknown>>(
            `SELECT * FROM "SubscriptionCheckoutRequest"
             WHERE ${conditions.join(" AND ")}
             LIMIT 1`,
            params,
          );
          return res.rows[0] ? await loadCheckoutRequest(runner, res.rows[0]) : null;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const data = args.data;
          const id = randomUUID();
          const res = await runner.query(
            `INSERT INTO "SubscriptionCheckoutRequest"
               ("id", "institutionId", "requestedByUserId", "idempotencyKeyHash", "requestHash",
                "intentHash", "status", "invoiceId", "updatedAt")
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid, NOW())`,
            [
              id,
              data.institutionId,
              data.requestedByUserId,
              data.idempotencyKeyHash,
              data.requestHash,
              data.intentHash,
              data.status ?? "READY",
              data.invoiceId,
            ],
          );
          return { id };
        },
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const where = args.where;
          const params: unknown[] = [];
          const conditions: string[] = [];
          for (const field of ["id", "invoiceId", "institutionId"] as const) {
            if (where[field]) {
              params.push(where[field]);
              conditions.push(`"${field}" = $${params.length}${field === "id" || field === "invoiceId" || field === "institutionId" ? "::uuid" : ""}`);
            }
          }
          if (where.status) {
            const statuses = typeof where.status === "string" ? [where.status] : (where.status as { in?: string[] }).in ?? [];
            params.push(statuses);
            conditions.push(`"status" = ANY($${params.length}::text[])`);
          }
          params.push(args.data.status);
          const result = await runner.query(
            `UPDATE "SubscriptionCheckoutRequest"
             SET "status" = $${params.length}, "updatedAt" = NOW()
             WHERE ${conditions.join(" AND ")}`,
            params,
          );
          return { count: result.affectedRows ?? result.rowCount ?? 0 };
        },
      },
      invoice: {
        create: async (args: { data: Record<string, unknown> }) => {
          const id = randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "Invoice" ("id", "invoiceNumber", "institutionId", "subscriptionId", "description", "currency", "subtotal", "tax", "total", "status", "issuedAt", "paidAt")
             VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz)`,
            [
              id,
              d.invoiceNumber,
              d.institutionId,
              d.subscriptionId ?? null,
              d.description ?? null,
              d.currency,
              d.subtotal,
              d.tax ?? 0,
              d.total,
              d.status,
              (d.issuedAt as Date).toISOString(),
              d.paidAt ? (d.paidAt as Date).toISOString() : null,
            ],
          );
          return { id };
        },
        update: async (args: { where: { id: string }; data: { status?: string; paidAt?: Date; subscriptionId?: string } }) => {
          await runner.query(
            `UPDATE "Invoice"
             SET "status" = COALESCE($2, "status"),
                 "paidAt" = COALESCE($3::timestamptz, "paidAt"),
                 "subscriptionId" = COALESCE($4::uuid, "subscriptionId")
             WHERE "id" = $1::uuid`,
            [
              args.where.id,
              args.data.status ?? null,
              args.data.paidAt ? args.data.paidAt.toISOString() : null,
              args.data.subscriptionId ?? null,
            ],
          );
          return { id: args.where.id };
        },
        updateMany: async (args: { where: { id: string; status?: string }; data: { status: string } }) => {
          const res = await runner.query(
            `UPDATE "Invoice" SET "status" = $2 WHERE "id" = $1::uuid AND ($3::text IS NULL OR "status" = $3)`,
            [args.where.id, args.data.status, args.where.status ?? null],
          );
          return { count: res.affectedRows ?? res.rowCount ?? 0 };
        },
      },
      payment: {
        findUnique: async (args: { where: { id?: string; providerOrderId?: string }; include?: unknown }) => {
          const byId = Boolean(args.where.id);
          const param = byId ? args.where.id : args.where.providerOrderId;
          const res = await runner.query<{
            id: string;
            invoiceId: string;
            amount: number;
            currency: string;
            provider: string;
            providerOrderId: string | null;
            providerReference: string | null;
            status: string;
            failureReason: string | null;
            metadata: unknown;
            inv_id: string;
            inv_institutionId: string;
            inv_total: number;
            inv_currency: string;
            inv_status: string;
          }>(
            `SELECT p.*,
                    i."id" as "inv_id",
                    i."institutionId" as "inv_institutionId",
                    i."total" as "inv_total",
                    i."currency" as "inv_currency",
                    i."status" as "inv_status"
             FROM "Payment" p
             JOIN "Invoice" i ON i."id" = p."invoiceId"
             WHERE ${byId ? `p."id" = $1::uuid` : `p."providerOrderId" = $1`}
             LIMIT 1`,
            [param],
          );
          const row = res.rows[0];
          if (!row) return null;
          return {
            id: row.id,
            invoiceId: row.invoiceId,
            amount: row.amount,
            currency: row.currency,
            provider: row.provider,
            providerOrderId: row.providerOrderId,
            providerReference: row.providerReference,
            status: row.status,
            failureReason: row.failureReason,
            metadata: row.metadata,
            invoice: {
              id: row.inv_id,
              institutionId: row.inv_institutionId,
              total: row.inv_total,
              currency: row.inv_currency,
              status: row.inv_status,
            },
          };
        },
        findMany: async (args: { where: Record<string, unknown> }) => {
          const invoiceWhere = (args.where.invoice as { institutionId: string; status: string }) ?? {};
          const res = await runner.query<{
            id: string;
            amount: number;
            providerOrderId: string | null;
            metadata: unknown;
            invoiceNumber: string;
            description: string | null;
            total: number;
            checkoutRequestId: string | null;
          }>(
            `SELECT p."id", p."amount", p."providerOrderId", p."metadata",
                    i."invoiceNumber", i."description", i."total",
                    cr."id" as "checkoutRequestId"
             FROM "Payment" p
             JOIN "Invoice" i ON i."id" = p."invoiceId"
             LEFT JOIN "SubscriptionCheckoutRequest" cr ON cr."invoiceId" = i."id"
             WHERE p."provider" = $1 AND p."status" = $2
               AND p."providerOrderId" IS NOT NULL AND p."providerReference" IS NULL
               AND p."currency" = $3
               AND p."createdAt" >= $4::timestamptz
               AND i."institutionId" = $5::uuid AND i."status" = $6
             ORDER BY p."createdAt" DESC
             LIMIT 10`,
            [
              args.where.provider,
              args.where.status,
              args.where.currency,
              ((args.where.createdAt as { gte?: Date })?.gte ?? new Date(0)).toISOString(),
              invoiceWhere.institutionId,
              invoiceWhere.status,
            ],
          );
          return res.rows.map((r) => ({
            id: r.id,
            amount: r.amount,
            providerOrderId: r.providerOrderId,
            metadata: r.metadata,
            invoice: {
              invoiceNumber: r.invoiceNumber,
              description: r.description,
              total: r.total,
              checkoutRequest: r.checkoutRequestId ? { id: r.checkoutRequestId } : null,
            },
          }));
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const id = randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "Payment" ("id", "invoiceId", "amount", "currency", "provider", "status", "metadata")
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb)`,
            [id, d.invoiceId, d.amount, d.currency, d.provider, d.status, JSON.stringify(d.metadata ?? {})],
          );
          return { id };
        },
        update: async (args: { where: { id: string }; data: { providerOrderId: string } }) => {
          await runner.query(
            `UPDATE "Payment" SET "providerOrderId" = $2, "updatedAt" = NOW() WHERE "id" = $1::uuid`,
            [args.where.id, args.data.providerOrderId],
          );
          return { id: args.where.id };
        },
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const where = args.where;
          const data = args.data;
          const allowedStatuses =
            typeof where.status === "string"
              ? [where.status]
              : Array.isArray((where.status as { in?: string[] } | undefined)?.in)
                ? ((where.status as { in: string[] }).in)
                : ["PENDING", "FAILED"];

          const conditions = [`"status" = ANY($1::text[])`, `"providerReference" IS NULL`];
          const params: unknown[] = [allowedStatuses];
          if (where.id) {
            params.push(where.id);
            conditions.push(`"id" = $${params.length}::uuid`);
          }
          if ("providerOrderId" in where) {
            if (where.providerOrderId === null) {
              conditions.push(`"providerOrderId" IS NULL`);
            } else {
              params.push(where.providerOrderId);
              conditions.push(`"providerOrderId" = $${params.length}`);
            }
          }
          if (where.provider) {
            params.push(where.provider);
            conditions.push(`"provider" = $${params.length}`);
          }

          const sets: string[] = [`"updatedAt" = NOW()`];
          if ("status" in data) {
            sets.push(`"status" = $${params.length + 1}`);
            params.push(data.status);
          }

          if ("providerReference" in data) {
            sets.push(`"providerReference" = $${params.length + 1}`);
            params.push(data.providerReference);
          }
          if ("providerOrderId" in data) {
            sets.push(`"providerOrderId" = $${params.length + 1}`);
            params.push(data.providerOrderId);
          }
          if ("failureReason" in data) {
            sets.push(`"failureReason" = $${params.length + 1}`);
            params.push(data.failureReason);
          }
          if ("paidAt" in data) {
            sets.push(`"paidAt" = $${params.length + 1}::timestamptz`);
            params.push(data.paidAt ? (data.paidAt as Date).toISOString() : null);
          }
          if ("metadata" in data && data.metadata !== undefined) {
            sets.push(`"metadata" = $${params.length + 1}::jsonb`);
            params.push(JSON.stringify(data.metadata));
          }

          const res = await runner.query(
            `UPDATE "Payment" SET ${sets.join(", ")} WHERE ${conditions.join(" AND ")}`,
            params,
          );
          return { count: res.affectedRows ?? res.rowCount ?? 0 };
        },
      },
      feePayment: {
        findFirst: async (args: { where: { gatewayOrderId: string } }) => {
          const res = await runner.query<{ id: string; status: string }>(
            `SELECT id, status FROM fee_payments WHERE "gatewayOrderId" = $1 LIMIT 1`,
            [args.where.gatewayOrderId],
          );
          return res.rows[0] ?? null;
        },
        update: async (args: { where: { id: string }; data: { status: string } }) => {
          await runner.query(`UPDATE fee_payments SET status = $1 WHERE id = $2::uuid`, [
            args.data.status, args.where.id,
          ]);
        },
      },
    };
  }

  let txChain = Promise.resolve();
  function runTransaction<T>(fnOrOps: ((tx: unknown) => Promise<T>) | Array<Promise<unknown>>) {
    if (Array.isArray(fnOrOps)) {
      return Promise.all(fnOrOps);
    }
    const exec = txChain.then(() =>
      pg.transaction(async (pgTx) => {
        const delegates = createDelegates(pgTx as unknown as QueryRunner);
        return fnOrOps(delegates);
      }),
    );
    txChain = exec.then(
      () => undefined,
      () => undefined,
    );
    return exec;
  }

  const rootDelegates = createDelegates(pg as unknown as QueryRunner);

  return { pg, rootDelegates, runTransaction };
}

function patchDbWithHarness(
  t: { after: (fn: () => Promise<void> | void) => void },
  harness: Awaited<ReturnType<typeof createPGliteHarness>>,
) {
  const globalDb = globalThis as typeof globalThis & { prisma?: typeof db };
  const originalPrisma = globalDb.prisma;
  const origEnv = {
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
    jwtSecret: process.env.JWT_SECRET,
  };
  const origFetch = globalThis.fetch;

  t.after(async () => {
    if (originalPrisma) globalDb.prisma = originalPrisma;
    else delete globalDb.prisma;
    globalThis.fetch = origFetch;
    if (origEnv.keyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = origEnv.keyId;
    if (origEnv.keySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = origEnv.keySecret;
    if (origEnv.webhookSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = origEnv.webhookSecret;
    if (origEnv.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = origEnv.jwtSecret;
    await harness.pg.close();
  });
  process.env.JWT_SECRET = TEST_KEYS.jwtSecret;
  globalDb.prisma = {
    ...harness.rootDelegates,
    $transaction: harness.runTransaction,
  } as unknown as typeof db;
}

async function seedTenantFixture(pg: PGlite) {
  const institutionId = randomUUID();
  const otherInstitutionId = randomUUID();
  const adminUserId = randomUUID();
  const studentUserId = randomUUID();
  const paidPlanId = randomUUID();
  const trialPlanId = randomUUID();
  const usdPlanId = randomUUID();
  const schoolPlanId = randomUUID();

  await pg.query(
    `INSERT INTO "Institution" ("id", "name", "status") VALUES ($1::uuid, 'Apex Test Inst', 'ACTIVE'), ($2::uuid, 'Other Inst', 'ACTIVE')`,
    [institutionId, otherInstitutionId],
  );
  await pg.query(
    `INSERT INTO institutions (id, status, "isActive")
     VALUES ($1::uuid, 'ACTIVE', true), ($2::uuid, 'ACTIVE', true)`,
    [institutionId, otherInstitutionId],
  );
  await pg.query(
    `INSERT INTO "users" ("id", "email", "passwordHash", "role", "isActive", "status", "institutionId")
     VALUES ($1::uuid, 'admin@apex.test', 'pw_hash_1', 'ADMIN', true, 'ACTIVE', $2::uuid),
            ($3::uuid, 'student@apex.test', 'pw_hash_2', 'STUDENT', true, 'ACTIVE', $2::uuid)`,
    [adminUserId, institutionId, studentUserId],
  );
  await pg.query(
    `INSERT INTO "institution_memberships" ("id", "userId", "email", "institutionId", "role", "isActive")
     VALUES ($1::uuid, $2::uuid, 'admin@apex.test', $3::uuid, 'ADMIN', true)`,
    [randomUUID(), adminUserId, institutionId],
  );
  await pg.query(
    `INSERT INTO "SubscriptionPlan" ("id", "code", "name", "billingCycle", "price", "currency", "institutionTypes")
     VALUES ($1::uuid, 'PRO_MONTHLY', 'Pro Monthly', 'MONTHLY', 2999, 'INR', ARRAY[]::text[]),
            ($2::uuid, $3, 'Free Trial', 'MONTHLY', 0, 'INR', ARRAY[]::text[]),
            ($4::uuid, 'GLOBAL_USD', 'USD Plan', 'MONTHLY', 50, 'USD', ARRAY[]::text[]),
            ($5::uuid, 'SCHOOL_ONLY', 'School Only', 'MONTHLY', 2999, 'INR', ARRAY['SCHOOL']::text[])`,
    [paidPlanId, trialPlanId, FREE_TRIAL_PLAN_CODE, usdPlanId, schoolPlanId],
  );

  const adminToken = await signToken({
    userId: adminUserId,
    email: "admin@apex.test",
    fullName: "Apex Admin",
    role: "ADMIN",
    institutionId,
    institutionName: "Apex Test Inst",
    passwordSig: computePasswordSignature("pw_hash_1"),
  });
  const studentToken = await signToken({
    userId: studentUserId,
    email: "student@apex.test",
    fullName: "Apex Student",
    role: "STUDENT",
    institutionId,
    institutionName: "Apex Test Inst",
    passwordSig: computePasswordSignature("pw_hash_2"),
  });
  const otherAdminUserId = randomUUID();
  await pg.query(
    `INSERT INTO "users" ("id", "email", "passwordHash", "role", "isActive", "status", "institutionId")
     VALUES ($1::uuid, 'admin@other.test', 'pw_hash_3', 'ADMIN', true, 'ACTIVE', $2::uuid)`,
    [otherAdminUserId, otherInstitutionId],
  );
  await pg.query(
    `INSERT INTO "institution_memberships" ("id", "userId", "email", "institutionId", "role", "isActive")
     VALUES ($1::uuid, $2::uuid, 'admin@other.test', $3::uuid, 'ADMIN', true)`,
    [randomUUID(), otherAdminUserId, otherInstitutionId],
  );
  const otherAdminToken = await signToken({
    userId: otherAdminUserId,
    email: "admin@other.test",
    fullName: "Other Admin",
    role: "ADMIN",
    institutionId: otherInstitutionId,
    institutionName: "Other Inst",
    passwordSig: computePasswordSignature("pw_hash_3"),
  });

  return {
    institutionId,
    otherInstitutionId,
    adminUserId,
    adminToken,
    studentToken,
    otherAdminToken,
    paidPlanId,
    trialPlanId,
    usdPlanId,
    schoolPlanId,
  };
}

function makeAuthRequest(
  url: string,
  method: "GET" | "POST",
  token?: string,
  body?: unknown,
  cookieName = "erp_session",
) {
  return new NextRequest(url, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { cookie: `${cookieName}=${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

test("billing handoff creates a host-only session, consumes once, and rejects stale password signatures", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  setTestRazorpayEnv();
  const fx = await seedTenantFixture(harness.pg);

  const unauthenticatedIssue = await issueBillingHandoffPost(
    makeAuthRequest("http://localhost/api/subscription/handoff", "POST", undefined, {}),
  );
  assert.equal(unauthenticatedIssue.status, 401);
  const studentIssue = await issueBillingHandoffPost(
    makeAuthRequest("http://localhost/api/subscription/handoff", "POST", fx.studentToken, {}),
  );
  assert.equal(studentIssue.status, 403);

  const issueResponse = await issueBillingHandoffPost(
    makeAuthRequest("http://localhost/api/subscription/handoff", "POST", fx.adminToken, {}),
  );
  assert.equal(issueResponse.status, 200);
  const issueResult = await issueResponse.json();
  const redirectUrl = new URL(issueResult.data.redirectUrl);
  assert.equal(redirectUrl.pathname, "/billing-handoff");
  assert.equal(redirectUrl.searchParams.has("handoff"), false);
  const handoffToken = new URLSearchParams(redirectUrl.hash.slice(1)).get("handoff");
  assert.ok(handoffToken);
  const issuedHandoff = await harness.pg.query<{ tokenHash: string }>(
    `SELECT "tokenHash" FROM "BillingHandoff" LIMIT 1`,
  );
  assert.equal(issuedHandoff.rows[0]?.tokenHash, hashBillingHandoffToken(handoffToken));

  const consumeRequest = () => makeAuthRequest(
    "http://localhost/api/subscription/handoff/consume",
    "POST",
    undefined,
    { token: handoffToken },
  );
  const otherSessionResponse = await consumeBillingHandoffPost(
    makeAuthRequest(
      "http://localhost/api/subscription/handoff/consume",
      "POST",
      fx.otherAdminToken,
      { token: handoffToken },
    ),
  );
  assert.equal(otherSessionResponse.status, 401);
  const consumeResponse = await consumeBillingHandoffPost(consumeRequest());
  const consumeResult = await consumeResponse.json();
  assert.equal(consumeResponse.status, 200, JSON.stringify(consumeResult));
  assert.equal(consumeResult.data.redirectUrl, "/subscriptions/plans");
  const sessionCookie = consumeResponse.cookies.get("erp_billing_session");
  assert.ok(sessionCookie?.value);
  assert.equal(consumeResponse.cookies.get(AUTH_COOKIE_NAME), undefined);
  assert.equal(consumeResponse.cookies.get("sst_session"), undefined);
  const session = await verifyToken(sessionCookie.value);
  assert.equal(session?.userId, fx.adminUserId);
  assert.equal(session?.institutionId, fx.institutionId);
  assert.equal(session?.passwordSig, computePasswordSignature("pw_hash_1"));
  const setCookieHeader = consumeResponse.headers.get("set-cookie") || "";
  assert.match(setCookieHeader, /HttpOnly/i);
  assert.doesNotMatch(setCookieHeader, /Domain=/i);

  const replayResponse = await consumeBillingHandoffPost(consumeRequest());
  assert.equal(replayResponse.status, 401);

  const missingResponse = await consumeBillingHandoffPost(
    makeAuthRequest("http://localhost/api/subscription/handoff/consume", "POST", undefined, {}),
  );
  assert.equal(missingResponse.status, 401);
  assert.equal((await missingResponse.json()).code, "HANDOFF_TOKEN_MALFORMED");

  const expiredHandoff = createBillingHandoff(new Date(0));
  await db.billingHandoff.create({
    data: {
      tokenHash: expiredHandoff.tokenHash,
      userId: fx.adminUserId,
      institutionId: fx.institutionId,
      passwordSignature: computePasswordSignature("pw_hash_1"),
      expiresAt: expiredHandoff.expiresAt,
    },
  });
  const expiredResponse = await consumeBillingHandoffPost(
    makeAuthRequest(
      "http://localhost/api/subscription/handoff/consume",
      "POST",
      undefined,
      { token: expiredHandoff.token },
    ),
  );
  assert.equal(expiredResponse.status, 401);
  assert.equal((await expiredResponse.json()).code, "HANDOFF_TOKEN_EXPIRED_OR_USED");

  const concurrentHandoff = createBillingHandoff();
  await db.billingHandoff.create({
    data: {
      tokenHash: concurrentHandoff.tokenHash,
      userId: fx.adminUserId,
      institutionId: fx.institutionId,
      passwordSignature: computePasswordSignature("pw_hash_1"),
      expiresAt: concurrentHandoff.expiresAt,
    },
  });
  const concurrentRequest = () => makeAuthRequest(
    "http://localhost/api/subscription/handoff/consume",
    "POST",
    fx.adminToken,
    { token: concurrentHandoff.token },
  );
  const concurrentResponses = await Promise.all([
    consumeBillingHandoffPost(concurrentRequest()),
    consumeBillingHandoffPost(concurrentRequest()),
  ]);
  assert.deepEqual(concurrentResponses.map((response) => response.status).sort(), [200, 401]);

  const resetHandoff = createBillingHandoff();
  await db.billingHandoff.create({
    data: {
      tokenHash: resetHandoff.tokenHash,
      userId: fx.adminUserId,
      institutionId: fx.institutionId,
      passwordSignature: computePasswordSignature("pw_hash_1"),
      expiresAt: resetHandoff.expiresAt,
    },
  });
  await harness.pg.query(`UPDATE "users" SET "passwordHash" = 'pw_hash_reset' WHERE "id" = $1::uuid`, [fx.adminUserId]);
  const staleSessionResponse = await consumeBillingHandoffPost(
    makeAuthRequest(
      "http://localhost/api/subscription/handoff/consume",
      "POST",
      undefined,
      { token: resetHandoff.token },
    ),
  );
  assert.equal(staleSessionResponse.status, 401);
  assert.equal((await staleSessionResponse.json()).code, "HANDOFF_SESSION_STALE");
  const staleReplay = await consumeBillingHandoffPost(
    makeAuthRequest(
      "http://localhost/api/subscription/handoff/consume",
      "POST",
      undefined,
      { token: resetHandoff.token },
    ),
  );
  assert.equal(staleReplay.status, 401);

  const crossTenantHandoff = createBillingHandoff();
  await db.billingHandoff.create({
    data: {
      tokenHash: crossTenantHandoff.tokenHash,
      userId: fx.adminUserId,
      institutionId: fx.otherInstitutionId,
      passwordSignature: computePasswordSignature("pw_hash_reset"),
      expiresAt: crossTenantHandoff.expiresAt,
    },
  });
  const crossTenantHandoffResponse = await consumeBillingHandoffPost(
    makeAuthRequest(
      "http://localhost/api/subscription/handoff/consume",
      "POST",
      undefined,
      { token: crossTenantHandoff.token },
    ),
  );
  assert.equal(crossTenantHandoffResponse.status, 403);
});

test("order + verify flow settles valid payment once, reuses pending order, blocks tampering and cross-tenant verify", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  setTestRazorpayEnv();
  const fx = await seedTenantFixture(harness.pg);

  const issueResponse = await issueBillingHandoffPost(
    makeAuthRequest("http://localhost/api/subscription/handoff", "POST", fx.adminToken, {}),
  );
  assert.equal(issueResponse.status, 200);
  const issueResult = await issueResponse.json();
  const handoffUrl = new URL(issueResult.data.redirectUrl);
  const handoffToken = new URLSearchParams(handoffUrl.hash.slice(1)).get("handoff");
  assert.ok(handoffToken);
  const consumeResponse = await consumeBillingHandoffPost(
    makeAuthRequest("http://localhost/api/subscription/handoff/consume", "POST", undefined, { token: handoffToken }),
  );
  assert.equal(consumeResponse.status, 200);
  const billingCookie = consumeResponse.cookies.get("erp_billing_session")?.value;
  assert.ok(billingCookie);

  let orderCreateCalls = 0;
  let loseOrderResponse = true;
  let rejectNextCredentialRequest = false;
  let mockOrderId = "order_SecAudit001";
  let mockProviderOrder: Record<string, unknown> | null = null;
  let currentPaymentResponse: Record<string, unknown> = {
    id: "pay_SecAudit001",
    order_id: mockOrderId,
    amount: 299900,
    currency: "INR",
    status: "captured",
    captured: true,
    notes: { institution_id: fx.institutionId },
  };

  globalThis.fetch = (async (url, init) => {
    const u = String(url);
    if (u.includes("/v1/orders")) {
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify({ items: mockProviderOrder ? [mockProviderOrder] : [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      orderCreateCalls += 1;
      const request = JSON.parse(String(init?.body || "{}")) as {
        amount: number;
        currency: string;
        receipt: string;
        notes: Record<string, string>;
      };
      if (rejectNextCredentialRequest) {
        rejectNextCredentialRequest = false;
        return new Response(JSON.stringify({ error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      mockProviderOrder = {
        id: mockOrderId,
        amount: request.amount,
        currency: request.currency,
        receipt: request.receipt,
        notes: request.notes,
        status: "created",
      };
      if (loseOrderResponse) {
        loseOrderResponse = false;
        throw new Error("Simulated network loss after Razorpay created the order.");
      }
      return new Response(
        JSON.stringify({ id: mockOrderId, amount: request.amount, currency: request.currency }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (u.includes("/v1/payments/")) {
      return new Response(JSON.stringify(currentPaymentResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;

  // Unauthorized & Student RBAC rejection
  const unauthRes = await orderPost(makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", undefined, { planId: fx.paidPlanId }));
  assert.equal(unauthRes.status, 401);

  const studentRes = await orderPost(makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.studentToken, { planId: fx.paidPlanId }));
  assert.equal(studentRes.status, 403);

  // USD plan rejection
  const usdRes = await orderPost(makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, { planId: fx.usdPlanId }));
  assert.equal(usdRes.status, 400);

  const incompatiblePlanRes = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, {
      planId: fx.schoolPlanId,
      idempotencyKey: randomUUID(),
    }),
  );
  assert.equal(incompatiblePlanRes.status, 409);

  rejectNextCredentialRequest = true;
  const credentialRejectRes = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", billingCookie, {
      planId: fx.paidPlanId,
      idempotencyKey: randomUUID(),
    }, "erp_billing_session"),
  );
  assert.equal(credentialRejectRes.status, 502);
  assert.equal((await credentialRejectRes.json()).code, "RAZORPAY_CREDENTIALS_REJECTED");
  assert.ok(credentialRejectRes.headers.get("x-correlation-id"));

  // Create order even if extra client price/amount fields are supplied (server ignores tampered price/amount)
  const idempotencyKey = randomUUID();
  const uncertainOrderRes = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", billingCookie, {
      planId: fx.paidPlanId,
      idempotencyKey,
      amount: 1,
      price: 0,
      currency: "USD",
    }, "erp_billing_session"),
  );
  const recoveredOrder = await uncertainOrderRes.json();
  assert.equal(uncertainOrderRes.status, 200, JSON.stringify(recoveredOrder));
  assert.equal(recoveredOrder.data.orderId, mockOrderId);
  assert.equal(orderCreateCalls, 2);

  const orderRes1 = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", billingCookie, {
      planId: fx.paidPlanId,
      idempotencyKey,
    }, "erp_billing_session"),
  );
  const orderJson1 = await orderRes1.json();
  assert.equal(orderRes1.status, 200, JSON.stringify(orderJson1));
  assert.equal(orderJson1.data.orderId, mockOrderId);
  assert.equal(orderJson1.data.reused, true);
  assert.equal(orderJson1.data.amount, 299900);
  assert.equal(orderJson1.data.currency, "INR");

  const invoiceRow = await harness.pg.query<{ id: string; institutionId: string }>(
    `SELECT "id", "institutionId" FROM "Invoice" WHERE "invoiceNumber" = $1`,
    [orderJson1.data.invoiceNumber],
  );
  assert.equal(invoiceRow.rows[0]?.institutionId, fx.institutionId);
  const checkoutInvoiceId = invoiceRow.rows[0]!.id;
  await harness.pg.query(
    `UPDATE "Payment" SET "providerOrderId" = NULL WHERE "providerOrderId" = $1`,
    [mockOrderId],
  );
  currentPaymentResponse.notes = {
    institution_id: fx.institutionId,
    invoice_id: checkoutInvoiceId,
  };

  // Rapid duplicate order click reuses pending order instead of creating second invoice
  const orderRes2 = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, {
      planId: fx.paidPlanId,
      idempotencyKey: randomUUID(),
    }),
  );
  assert.equal(orderRes2.status, 200);
  const orderJson2 = await orderRes2.json();
  assert.equal(orderJson2.data.reused, true);
  assert.equal(orderJson2.data.orderId, mockOrderId);
  assert.equal(orderCreateCalls, 2);
  await harness.pg.query(
    `UPDATE "Payment" SET "providerOrderId" = NULL WHERE "providerOrderId" = $1`,
    [mockOrderId],
  );

  const mismatchedIdempotencyRes = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, {
      planId: fx.paidPlanId,
      renewalSubscriptionId: randomUUID(),
      idempotencyKey,
    }),
  );
  assert.equal(mismatchedIdempotencyRes.status, 409);
  assert.equal((await mismatchedIdempotencyRes.json()).code, "IDEMPOTENCY_KEY_REUSED");

  // Cross-tenant admin cannot verify Apex's order
  const crossTenantVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.otherAdminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
    }),
  );
  assert.equal(crossTenantVerify.status, 404);
  const unclaimedPayment = await harness.pg.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM "Payment" WHERE "providerOrderId" = $1`,
    [mockOrderId],
  );
  assert.equal(unclaimedPayment.rows[0]?.count, "0");

  // Invalid signature rejected
  const badSigVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: "0".repeat(64),
    }),
  );
  assert.equal(badSigVerify.status, 400);

  // Uncaptured authorized payment rejected
  currentPaymentResponse = {
    id: "pay_SecAudit001",
    order_id: mockOrderId,
    amount: 299900,
    currency: "INR",
    status: "authorized",
    captured: false,
    notes: { institution_id: fx.institutionId, invoice_id: checkoutInvoiceId },
  };
  const uncapturedVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
    }),
  );
  assert.equal(uncapturedVerify.status, 409);

  // Wrong amount from provider rejected
  currentPaymentResponse = {
    id: "pay_SecAudit001",
    order_id: mockOrderId,
    amount: 100,
    currency: "INR",
    status: "captured",
    captured: true,
  };
  const wrongAmountVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
    }),
  );
  assert.equal(wrongAmountVerify.status, 409);

  // Provider currency must match both the order and invoice currency.
  currentPaymentResponse = {
    id: "pay_SecAudit001",
    order_id: mockOrderId,
    amount: 299900,
    currency: "USD",
    status: "captured",
    captured: true,
  };
  const wrongCurrencyVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
    }),
  );
  assert.equal(wrongCurrencyVerify.status, 409);

  // Wrong institution note rejected
  currentPaymentResponse = {
    id: "pay_SecAudit001",
    order_id: mockOrderId,
    amount: 299900,
    currency: "INR",
    status: "captured",
    captured: true,
    notes: { institution_id: fx.otherInstitutionId },
  };
  const wrongTenantNoteVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
    }),
  );
  assert.equal(wrongTenantNoteVerify.status, 409);

  // Valid captured verification settles once and activates subscription
  currentPaymentResponse = {
    id: "pay_SecAudit001",
    order_id: mockOrderId,
    amount: 299900,
    currency: "INR",
    status: "captured",
    captured: true,
    notes: { institution_id: fx.institutionId },
  };
  const okVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
      amount: 1,
      currency: "USD",
      planId: fx.usdPlanId,
    }),
  );
  assert.equal(okVerify.status, 200);
  const okVerifyJson = await okVerify.json();
  assert.equal(okVerifyJson.data.alreadyProcessed, false);

  // Idempotent repeat /verify call returns alreadyProcessed without extra subscription
  const repeatVerify = await verifyPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/verify", "POST", fx.adminToken, {
      orderId: mockOrderId,
      paymentId: "pay_SecAudit001",
      signature: signCheckout(mockOrderId, "pay_SecAudit001"),
    }),
  );
  assert.equal(repeatVerify.status, 200);
  const repeatJson = await repeatVerify.json();
  assert.equal(repeatJson.data.alreadyProcessed, true);

  const subCount = await harness.pg.query<{ count: string }>(
    `SELECT COUNT(*)::text as count FROM "InstitutionSubscription" WHERE "institutionId" = $1::uuid`,
    [fx.institutionId],
  );
  assert.equal(subCount.rows[0].count, "1");
  const activatedPlan = await harness.pg.query<{ planId: string }>(
    `SELECT "planId" FROM "InstitutionSubscription" WHERE "institutionId" = $1::uuid`,
    [fx.institutionId],
  );
  assert.equal(activatedPlan.rows[0].planId, fx.paidPlanId);
});

test("free trial plan can only be activated once and cannot be renewed", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  setTestRazorpayEnv();
  const fx = await seedTenantFixture(harness.pg);

  const firstTrial = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, {
      planId: fx.trialPlanId,
      idempotencyKey: randomUUID(),
    }),
  );
  assert.equal(firstTrial.status, 200);
  const firstTrialJson = await firstTrial.json();
  assert.equal(firstTrialJson.data.free, true);

  // Expire that trial artificially in DB and verify re-claiming FREE_TRIAL or renewing it fails 409
  await harness.pg.query(
    `UPDATE "InstitutionSubscription" SET "status" = 'EXPIRED', "endsAt" = NOW() - INTERVAL '1 day' WHERE "id" = $1::uuid`,
    [firstTrialJson.data.subscriptionId],
  );

  const secondTrial = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, {
      planId: fx.trialPlanId,
      idempotencyKey: randomUUID(),
    }),
  );
  assert.equal(secondTrial.status, 409);

  const renewTrial = await orderPost(
    makeAuthRequest("http://localhost/api/admin/subscriptions/order", "POST", fx.adminToken, {
      planId: fx.trialPlanId,
      renewalSubscriptionId: firstTrialJson.data.subscriptionId,
      idempotencyKey: randomUUID(),
    }),
  );
  assert.equal(renewTrial.status, 409);
});

test("student-fee failure webhooks remain independent of subscription mode activation", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  setTestRazorpayEnv();
  const previousMode = process.env.RAZORPAY_SUBSCRIPTION_MODE;
  t.after(() => {
    if (previousMode === undefined) delete process.env.RAZORPAY_SUBSCRIPTION_MODE;
    else process.env.RAZORPAY_SUBSCRIPTION_MODE = previousMode;
  });
  process.env.RAZORPAY_SUBSCRIPTION_MODE = "live";
  const orderId = "order_FeeTest01";
  await harness.pg.query(
    `INSERT INTO fee_payments (id, "gatewayOrderId", status) VALUES ($1::uuid, $2, 'PENDING')`,
    [randomUUID(), orderId],
  );
  const raw = JSON.stringify({
    event: "payment.failed",
    payload: { payment: { entity: {
      id: "pay_FeeTest01", order_id: orderId, amount: 100, currency: "INR",
    } } },
  });
  const response = await webhookPost(new NextRequest("http://localhost/api/webhooks/razorpay", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signWebhook(raw) },
    body: raw,
  }));
  assert.equal(response.status, 200);
  const rows = await harness.pg.query<{ status: string }>(
    `SELECT status FROM fee_payments WHERE "gatewayOrderId" = $1`, [orderId],
  );
  assert.equal(rows.rows[0]?.status, "FAILED");
});

test("webhook fencing deduplicates retries, serializes concurrent duplicates, rejects uncaptured/wrong payloads, handles retry after failed, and blocks late payment.failed", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  setTestRazorpayEnv();
  const fx = await seedTenantFixture(harness.pg);

  const invoiceId = randomUUID();
  const orderId = "order_WebhookTest01";
  await harness.pg.query(
    `INSERT INTO "Invoice" ("id", "invoiceNumber", "institutionId", "description", "currency", "subtotal", "tax", "total", "status", "issuedAt")
     VALUES ($1::uuid, 'SST-WH-001', $2::uuid, 'Pro Monthly', 'INR', 2999, 0, 2999, 'ISSUED', NOW() - INTERVAL '72 hours')`,
    [invoiceId, fx.institutionId],
  );
  await harness.pg.query(
    `INSERT INTO "Payment" ("id", "invoiceId", "amount", "currency", "provider", "providerOrderId", "status", "metadata", "createdAt")
     VALUES ($1::uuid, $2::uuid, 2999, 'INR', 'RAZORPAY_TEST', $3, 'PENDING', $4::jsonb, NOW() - INTERVAL '72 hours')`,
    [
      randomUUID(),
      invoiceId,
      orderId,
      JSON.stringify({ planId: fx.paidPlanId, billingCycle: "MONTHLY", customCycleDays: null, renewalSubscriptionId: null }),
    ],
  );

  const makeWebhookReq = (bodyObj: unknown, eventId?: string, overrideSig?: string) => {
    const raw = JSON.stringify(bodyObj);
    return new NextRequest("http://localhost/api/webhooks/razorpay", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": overrideSig ?? signWebhook(raw),
        ...(eventId ? { "x-razorpay-event-id": eventId } : {}),
      },
      body: raw,
    });
  };

  // Invalid signature returns 401
  const badSig = await webhookPost(
    makeWebhookReq({ event: "payment.captured", payload: {} }, "evt_bad_sig", "f".repeat(64)),
  );
  assert.equal(badSig.status, 401);

  // Uncaptured event returns 409
  const uncaptured = await webhookPost(
    makeWebhookReq(
      {
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: "pay_Uncap01",
              order_id: orderId,
              amount: 299900,
              currency: "INR",
              status: "authorized",
              captured: false,
            },
          },
        },
      },
      "evt_uncap_01",
    ),
  );
  assert.equal(uncaptured.status, 409);

  // Step A: payment.failed marks order FAILED and records failed payment ID
  const failRes = await webhookPost(
    makeWebhookReq(
      {
        event: "payment.failed",
        payload: {
          payment: {
            entity: {
              id: "pay_FailAttempt01",
              order_id: orderId,
              amount: 299900,
              currency: "INR",
              status: "failed",
              error_description: "Bank declined",
            },
          },
        },
      },
      "evt_fail_01",
    ),
  );
  assert.equal(failRes.status, 200);

  // Step B: replay of failed payment ID pay_FailAttempt01 as captured is blocked 409
  const replayFailed = await webhookPost(
    makeWebhookReq(
      {
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: "pay_FailAttempt01",
              order_id: orderId,
              amount: 299900,
              currency: "INR",
              status: "captured",
              captured: true,
            },
          },
        },
      },
      "evt_replay_failed_01",
    ),
  );
  assert.equal(replayFailed.status, 409);

  // Step C: concurrent duplicate webhooks for valid retry (>72h old order!) with new payment ID pay_RetrySuccess02
  const successBody = {
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: "pay_RetrySuccess02",
          order_id: orderId,
          amount: 299900,
          currency: "INR",
          status: "captured",
          captured: true,
          notes: { institution_id: fx.institutionId, invoice_id: invoiceId },
        },
      },
    },
  };
  const [c1, c2] = await Promise.all([
    webhookPost(makeWebhookReq(successBody, "evt_retry_cap_02")),
    webhookPost(makeWebhookReq(successBody, "evt_retry_cap_02")),
  ]);
  assert.ok([c1.status, c2.status].includes(200));
  for (const res of [c1, c2]) {
    assert.ok(res.status === 200 || res.status === 409);
  }

  // Exact same event ID replay returns duplicate: true
  const dupRes = await webhookPost(makeWebhookReq(successBody, "evt_retry_cap_02"));
  assert.equal(dupRes.status, 200);
  const dupJson = await dupRes.json();
  assert.equal(dupJson.duplicate, true);

  const orderPaidRes = await webhookPost(makeWebhookReq({
    event: "order.paid",
    payload: {
      payment: { entity: {
        id: "pay_RetrySuccess02",
        order_id: orderId,
        amount: 299900,
        currency: "INR",
        status: "captured",
        captured: true,
        notes: { institution_id: fx.institutionId, invoice_id: invoiceId },
      } },
      order: { entity: {
        id: orderId,
        amount: 299900,
        amount_paid: 299900,
        amount_due: 0,
        currency: "INR",
        status: "paid",
      } },
    },
  }, "evt_order_paid_02"));
  assert.equal(orderPaidRes.status, 200);

  // Late payment.failed webhook arriving after SUCCEEDED leaves SUCCEEDED & ACTIVE intact
  const lateFailRes = await webhookPost(
    makeWebhookReq(
      {
        event: "payment.failed",
        payload: {
          payment: {
            entity: {
              id: "pay_LateFail03",
              order_id: orderId,
              amount: 299900,
              currency: "INR",
              status: "failed",
              error_description: "Delayed failure",
            },
          },
        },
      },
      "evt_late_fail_03",
    ),
  );
  assert.equal(lateFailRes.status, 200);

  const finalState = await harness.pg.query<{ p_status: string; p_ref: string; i_status: string }>(
    `SELECT p."status" as "p_status", p."providerReference" as "p_ref", i."status" as "i_status"
     FROM "Payment" p JOIN "Invoice" i ON i."id" = p."invoiceId"
     WHERE p."providerOrderId" = $1`,
    [orderId],
  );
  assert.equal(finalState.rows[0].p_status, "SUCCEEDED");
  assert.equal(finalState.rows[0].p_ref, "pay_RetrySuccess02");
  assert.equal(finalState.rows[0].i_status, "PAID");

  const activeSubs = await harness.pg.query<{ count: string }>(
    `SELECT COUNT(*)::text as count FROM "InstitutionSubscription" WHERE "institutionId" = $1::uuid AND "status" = 'ACTIVE'`,
    [fx.institutionId],
  );
  assert.equal(activeSubs.rows[0].count, "1");
});

test("expired subscription renewal activates from paidAt and concurrent same-institution renewals serialize cleanly", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  setTestRazorpayEnv();
  const fx = await seedTenantFixture(harness.pg);

  const expiredSubId = randomUUID();
  const pastEnd = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
  await harness.pg.query(
    `INSERT INTO "InstitutionSubscription" ("id", "institutionId", "planId", "status", "startsAt", "endsAt", "renewsAt")
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'EXPIRED', $4::timestamptz, $5::timestamptz, $5::timestamptz)`,
    [expiredSubId, fx.institutionId, fx.paidPlanId, new Date(pastEnd.getTime() - 30 * 86400_000).toISOString(), pastEnd.toISOString()],
  );

  // Two concurrent distinct renewal orders on the same subscription serialize via Institution FOR UPDATE
  const invA = randomUUID();
  const invB = randomUUID();
  await harness.pg.query(
    `INSERT INTO "Invoice" ("id", "invoiceNumber", "institutionId", "subscriptionId", "currency", "subtotal", "tax", "total", "status", "issuedAt")
     VALUES ($1::uuid, 'SST-RN-1', $3::uuid, $4::uuid, 'INR', 2999, 0, 2999, 'ISSUED', NOW()),
            ($2::uuid, 'SST-RN-2', $3::uuid, $4::uuid, 'INR', 2999, 0, 2999, 'ISSUED', NOW())`,
    [invA, invB, fx.institutionId, expiredSubId],
  );
  await harness.pg.query(
    `INSERT INTO "Payment" ("id", "invoiceId", "amount", "currency", "provider", "providerOrderId", "status", "metadata")
     VALUES ($1::uuid, $2::uuid, 2999, 'INR', 'RAZORPAY_TEST', 'order_RenewA', 'PENDING', $4::jsonb),
            ($3::uuid, $5::uuid, 2999, 'INR', 'RAZORPAY_TEST', 'order_RenewB', 'PENDING', $4::jsonb)`,
    [
      randomUUID(),
      invA,
      randomUUID(),
      JSON.stringify({ planId: fx.paidPlanId, billingCycle: "MONTHLY", customCycleDays: null, renewalSubscriptionId: expiredSubId }),
      invB,
    ],
  );

  const [r1, r2] = await Promise.all([
    settleCapturedSubscriptionPayment({ orderId: "order_RenewA", paymentId: "pay_RenewA", amount: 299900, currency: "INR" }),
    settleCapturedSubscriptionPayment({ orderId: "order_RenewB", paymentId: "pay_RenewB", amount: 299900, currency: "INR" }),
  ]);
  assert.equal(r1.alreadyProcessed, false);
  assert.equal(r2.alreadyProcessed, false);

  const subAfter = await harness.pg.query<{ status: string; endsAt: string }>(
    `SELECT "status", "endsAt" FROM "InstitutionSubscription" WHERE "id" = $1::uuid`,
    [expiredSubId],
  );
  assert.equal(subAfter.rows[0].status, "ACTIVE");
  // Serialized additive renewal gives ~2 months from now (at least 55 days from now)
  const msRemaining = new Date(subAfter.rows[0].endsAt).getTime() - Date.now();
  assert.ok(msRemaining > 55 * 24 * 60 * 60 * 1000);
});

test("stale worker cannot overwrite newer reclaimed webhook claim in PlatformSetting", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);

  const eventId = `sub_razorpay:evt_stale_${randomUUID()}`;
  const t0 = new Date("2026-12-01T10:00:00.000Z");
  const tAfterLease = new Date("2026-12-01T10:06:00.000Z");

  const claim1 = await PaymentGatewayService.beginWebhookEvent(eventId, "inst-1", "RAZORPAY_SUBSCRIPTION", {
    requirePersistence: true,
    leaseMs: 60_000,
    now: t0,
  });
  assert.equal(claim1.status, "CLAIMED");

  const claim2 = await PaymentGatewayService.beginWebhookEvent(eventId, "inst-1", "RAZORPAY_SUBSCRIPTION", {
    requirePersistence: true,
    leaseMs: 60_000,
    now: tAfterLease,
  });
  assert.equal(claim2.status, "CLAIMED");
  assert.notEqual(claim1.claimToken, claim2.claimToken);

  // Stale worker completes -> MUST return CLAIM_LOST and preserve claim2
  const staleComplete = await PaymentGatewayService.completeWebhookEvent(
    eventId,
    "inst-1",
    "RAZORPAY_SUBSCRIPTION",
    claim1.claimToken,
    { requirePersistence: true, now: tAfterLease },
  );
  assert.deepEqual(staleComplete, { completed: false, reason: "CLAIM_LOST" });

  // Stale worker releases -> MUST return released: false
  const staleRelease = await PaymentGatewayService.releaseWebhookEvent(eventId, claim1.claimToken, {
    now: tAfterLease,
  });
  assert.deepEqual(staleRelease, { released: false });

  // Active worker completes cleanly
  const validComplete = await PaymentGatewayService.completeWebhookEvent(
    eventId,
    "inst-1",
    "RAZORPAY_SUBSCRIPTION",
    claim2.claimToken,
    { requirePersistence: true, now: tAfterLease },
  );
  assert.deepEqual(validComplete, { completed: true });
});

test("failed webhook processing remains recorded and can be retried idempotently", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  const eventId = `sub_razorpay:evt_failed_${randomUUID()}`;
  const firstClaim = await PaymentGatewayService.beginWebhookEvent(
    eventId,
    "inst-1",
    "RAZORPAY_SUBSCRIPTION",
    { requirePersistence: true },
  );
  assert.equal(firstClaim.status, "CLAIMED");
  if (firstClaim.status !== "CLAIMED") return;

  assert.deepEqual(
    await PaymentGatewayService.releaseWebhookEvent(eventId, firstClaim.claimToken, { failureCode: "PROCESSING_FAILED" }),
    { released: true },
  );
  const stored = await harness.pg.query<{ value: { status: string; failureCode: string } }>(
    `SELECT "value" FROM "PlatformSetting" WHERE "key" = $1`,
    [`webhook_event:${eventId}`],
  );
  assert.equal(stored.rows[0]?.value.status, "FAILED");
  assert.equal(stored.rows[0]?.value.failureCode, "PROCESSING_FAILED");

  const retryClaim = await PaymentGatewayService.beginWebhookEvent(
    eventId,
    "inst-1",
    "RAZORPAY_SUBSCRIPTION",
    { requirePersistence: true },
  );
  assert.equal(retryClaim.status, "CLAIMED");
});

test("portal subscription GET blocks unauthenticated/student roles, live creds rejected, legacy unverified activation disabled, UI checkout guards enforce lock", async (t) => {
  const harness = await createPGliteHarness();
  patchDbWithHarness(t, harness);
  const fx = await seedTenantFixture(harness.pg);

  const unauthGet = await subscriptionGet(makeAuthRequest("http://localhost/api/subscription", "GET"));
  assert.equal(unauthGet.status, 401);

  const studentGet = await subscriptionGet(makeAuthRequest("http://localhost/api/subscription", "GET", fx.studentToken));
  assert.equal(studentGet.status, 403);

  // Live Razorpay credentials must be rejected with 503
  process.env.RAZORPAY_KEY_ID = "rzp_live_forbidden";
  process.env.RAZORPAY_KEY_SECRET = "live_secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "wh_secret";
  assert.throws(
    () => verifyWebhookSignature("{}", "0".repeat(64)),
    (err: unknown) => err instanceof BillingIntegrationError && err.code === "RAZORPAY_TEST_MODE_REQUIRED",
  );

  // Missing webhook secret must be rejected with 503
  process.env.RAZORPAY_KEY_ID = TEST_KEYS.keyId;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  assert.throws(
    () => verifyWebhookSignature("{}", "0".repeat(64)),
    (err: unknown) => err instanceof BillingIntegrationError && err.code === "RAZORPAY_WEBHOOK_NOT_CONFIGURED",
  );

  // Unused legacy helper fail-closed
  const legacyRes = await activatePaidSubscription({
    institutionId: fx.institutionId,
    planId: fx.paidPlanId,
    amountPaid: 2999,
    currency: "INR",
    paymentId: "pay_legacy",
    provider: "RAZORPAY_TEST",
    paymentStatus: "CAPTURED",
  });
  assert.equal(legacyRes.success, false);
  assert.equal(legacyRes.code, "UNVERIFIED_PATH_DISABLED");

  // UI submit-lock and script readiness helpers
  assert.equal(
    canBeginSubscriptionCheckout({
      inFlight: true,
      pendingPlanId: null,
      planPrice: 2999,
      planCurrency: "INR",
      checkoutReady: true,
      activeWithoutExpiry: false,
    }),
    false,
  );
  assert.equal(
    canBeginSubscriptionCheckout({
      inFlight: false,
      pendingPlanId: "plan-a",
      planPrice: 2999,
      planCurrency: "INR",
      checkoutReady: true,
      activeWithoutExpiry: false,
    }),
    false,
  );
  assert.equal(
    canBeginSubscriptionCheckout({
      inFlight: false,
      pendingPlanId: null,
      planPrice: 2999,
      planCurrency: "USD",
      checkoutReady: true,
      activeWithoutExpiry: false,
    }),
    false,
  );
  assert.equal(
    canBeginSubscriptionCheckout({
      inFlight: false,
      pendingPlanId: null,
      planPrice: 2999,
      planCurrency: "INR",
      checkoutReady: false,
      activeWithoutExpiry: false,
    }),
    false,
  );
  assert.deepEqual(resolveCheckoutScriptReadyState(false), {
    checkoutReady: false,
    checkoutLoadFailed: true,
  });
  assert.deepEqual(resolveCheckoutScriptReadyState(true), {
    checkoutReady: true,
    checkoutLoadFailed: false,
  });

  // Refunded payment settlement blocked
  const refundedInvId = randomUUID();
  await harness.pg.query(
    `INSERT INTO "Invoice" ("id", "invoiceNumber", "institutionId", "currency", "subtotal", "tax", "total", "status", "issuedAt")
     VALUES ($1::uuid, 'SST-REF-1', $2::uuid, 'INR', 2999, 0, 2999, 'ISSUED', NOW())`,
    [refundedInvId, fx.institutionId],
  );
  await harness.pg.query(
    `INSERT INTO "Payment" ("id", "invoiceId", "amount", "currency", "provider", "providerOrderId", "status", "metadata")
     VALUES ($1::uuid, $2::uuid, 2999, 'INR', 'RAZORPAY_TEST', 'order_Refunded01', 'REFUNDED', $3::jsonb)`,
    [randomUUID(), refundedInvId, JSON.stringify({ planId: fx.paidPlanId })],
  );
  await assert.rejects(
    () =>
      settleCapturedSubscriptionPaymentInTransaction(harness.rootDelegates as unknown as never, {
        orderId: "order_Refunded01",
        paymentId: "pay_Refunded01",
        amount: 299900,
        currency: "INR",
      }),
    (err: unknown) => err instanceof BillingIntegrationError && err.code === "PAYMENT_ALREADY_REFUNDED",
  );
  void markSubscriptionPaymentFailed;
});

test("billing session cookie is isolated from ERP cookies and scoped to central portal paths", async () => {
  const { BILLING_SESSION_COOKIE_NAME, isBillingPortalPath } = await import("../lib/auth/billing-session");
  assert.notEqual(BILLING_SESSION_COOKIE_NAME, AUTH_COOKIE_NAME);
  assert.notEqual(BILLING_SESSION_COOKIE_NAME, "sst_session");
  for (const p of ["/subscriptions", "/subscriptions/plans", "/billing-handoff", "/api/admin/subscriptions/order"]) assert.equal(isBillingPortalPath(p), true, p);
  for (const p of ["/admin/subscriptions", "/subscription", "/api/auth/me", "/api/subscription/handoff", "/subscriptionsx"]) assert.equal(isBillingPortalPath(p), false, p);
});

test("order persistence preserves definitive Razorpay credential rejections instead of returning unknown 503", async () => {
  const rejected = new BillingIntegrationError(
    "Razorpay rejected the test credentials.",
    502,
    "RAZORPAY_CREDENTIALS_REJECTED",
    { upstreamStatus: 401, providerCode: "BAD_REQUEST_ERROR", providerDescription: "Authentication failed", elapsedMs: 42 },
  );
  await assert.rejects(
    createAndPersistOrder({
      invoiceNumber: "TEST-ORDER",
      create: async () => { throw rejected; },
      persist: async () => 0,
      lookup: async () => null,
      onOrderReceived: () => assert.fail("No order exists after provider authentication rejection."),
    }),
    (error: unknown) => error === rejected,
  );
});
