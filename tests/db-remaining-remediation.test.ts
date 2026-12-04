import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";

const INST_ID = "11111111-1111-4111-8111-111111111111";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}

test("DB-039: lib/db.ts fails closed without DATABASE_URL and reuses global.prisma before creating Pool/PrismaPg", async () => {
  const saved = {
    DATABASE_URL: process.env.DATABASE_URL,
    POSTGRES_PRISMA_URL: process.env.POSTGRES_PRISMA_URL,
    POSTGRES_URL: process.env.POSTGRES_URL,
    SUPABASE_DATABASE_URL: process.env.SUPABASE_DATABASE_URL,
    globalPrisma: (global as any).prisma,
  };

  try {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_PRISMA_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.SUPABASE_DATABASE_URL;
    (global as any).prisma = undefined;

    const mod = await import(`../lib/db?t=${Date.now()}-missing-env`);
    assert.throws(
      () => mod.getRootPrismaClient(),
      /DATABASE_URL is required/
    );

    const sentinel = { $queryRaw: async () => [], $executeRaw: async () => 0 };
    (global as any).prisma = sentinel;
    const mod2 = await import(`../lib/db?t=${Date.now()}-reuse`);
    assert.equal(mod2.getRootPrismaClient(), sentinel);
  } finally {
    process.env.DATABASE_URL = saved.DATABASE_URL;
    process.env.POSTGRES_PRISMA_URL = saved.POSTGRES_PRISMA_URL;
    process.env.POSTGRES_URL = saved.POSTGRES_URL;
    process.env.SUPABASE_DATABASE_URL = saved.SUPABASE_DATABASE_URL;
    (global as any).prisma = saved.globalPrisma;
  }
});

test("DB-026: PaymentGatewayService webhook lease methods fail closed by default on DB errors", async () => {
  const failingDb = {
    $queryRaw: async () => {
      throw new Error("Simulated PostgreSQL outage");
    },
  };
  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: failingDb, db: failingDb },
    "../db": { __esModule: true, default: failingDb, db: failingDb },
  });

  try {
    const { PaymentGatewayService } = await import(
      `../lib/services/payment-gateway.service?t=${Date.now()}-fail-closed`
    );
    await assert.rejects(
      () => PaymentGatewayService.beginWebhookEvent("evt-1", INST_ID, "RAZORPAY"),
      /Simulated PostgreSQL outage/
    );
    await assert.rejects(
      () => PaymentGatewayService.completeWebhookEvent("evt-1", INST_ID, "RAZORPAY", "claim-1"),
      /Simulated PostgreSQL outage/
    );
  } finally {
    restore();
  }
});

test("DB-031: student/resources POST wraps booking and approval creation in $transaction and rolls back on failure", async () => {
  let committedBooking: any = null;
  const db = {
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      let stagedBooking: any = null;
      const tx = {
        resourceBooking: {
          create: async ({ data }: any) => {
            stagedBooking = { id: "bk-1", ...data };
            return stagedBooking;
          },
        },
        approvalRequest: {
          create: async () => {
            throw new Error("Simulated approval insert failure");
          },
        },
      };
      const out = await cb(tx);
      committedBooking = stagedBooking;
      return out;
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-1",
        institutionId: INST_ID,
        studentId: "stu-1",
        role: "STUDENT",
      }),
    },
    "@/lib/security/tenant": { assertTenant: () => {} },
    "@/lib/security/authorize": { authorizeStudentOrParentAccess: async () => {} },
    "@/lib/services/approval.service": { submitRequest: async () => ({}) },
  });

  try {
    const { POST } = await import(`../app/api/student/resources/route?t=${Date.now()}-tx`);
    const res = await POST(
      new NextRequest("http://localhost/api/student/resources", {
        method: "POST",
        body: JSON.stringify({
          resourceType: "LAB_WORKSTATION",
          resourceName: "Lab 1",
          bookingDate: "2026-12-10",
          timeSlot: "10:00-11:00",
          purpose: "Project",
        }),
      })
    );
    assert.equal(res.status, 500);
    assert.equal(committedBooking, null);
  } finally {
    restore();
  }
});

test("DB-040: prisma/seed.ts uses PrismaPg driver adapter with Pool instead of bare PrismaClient()", () => {
  const seedSrc = fs.readFileSync(path.join(process.cwd(), "prisma/seed.ts"), "utf8");
  assert.match(seedSrc, /from "@prisma\/adapter-pg"/);
  assert.match(seedSrc, /new PrismaClient\(\{ adapter: new PrismaPg\(seedPool\) \}\)/);
});
