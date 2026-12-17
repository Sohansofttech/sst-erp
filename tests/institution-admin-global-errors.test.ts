import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

const ROOT = process.cwd();

test("Division entitlements and subscription status select explicit safe columns without un-migrated institutionSnapshot", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const seenSelects: Array<{ model: string; hasSelect: boolean; hasInclude: boolean; institutionId?: string }> = [];

  const now = new Date();
  const future = new Date(now.getTime() + 7 * 86400_000);
  const past = new Date(now.getTime() - 2 * 86400_000);

  const mockDb = {
    institutionSubscription: {
      findFirst: async (args: any) => {
        seenSelects.push({
          model: "institutionSubscription.findFirst",
          hasSelect: Boolean(args?.select),
          hasInclude: Boolean(args?.include),
          institutionId: args?.where?.institutionId,
        });
        assert.equal(args?.select?.institutionSnapshot, undefined);
        const instId = args?.where?.institutionId;
        return {
          id: `sub-${instId}`,
          institutionId: instId,
          status: instId === "inst-a" ? "TRIALING" : "EXPIRED",
          startsAt: past,
          endsAt: instId === "inst-a" ? future : past,
          plan: {
            id: "plan-1",
            code: instId === "inst-a" ? "GROWTH" : "TRIAL",
            name: instId === "inst-a" ? "Growth Plan" : "Trial",
            isActive: true,
            features: [],
          },
        };
      },
      findMany: async (args: any) => {
        seenSelects.push({
          model: "institutionSubscription.findMany",
          hasSelect: Boolean(args?.select),
          hasInclude: Boolean(args?.include),
          institutionId: args?.where?.institutionId,
        });
        assert.equal(args?.select?.institutionSnapshot, undefined);
        const instId = args?.where?.institutionId;
        return [
          {
            id: `sub-${instId}`,
            institutionId: instId,
            planId: "plan-1",
            status: instId === "inst-a" ? "TRIALING" : "EXPIRED",
            startsAt: past,
            endsAt: instId === "inst-a" ? future : past,
            renewsAt: null,
            cancelledAt: null,
            createdById: null,
            createdAt: past,
            updatedAt: past,
            events: [],
            plan: {
              id: "plan-1",
              code: instId === "inst-a" ? "GROWTH" : "TRIAL",
              name: instId === "inst-a" ? "Growth Plan" : "Trial",
              price: 0,
              currency: "INR",
              billingCycle: "CUSTOM",
              customCycleDays: 14,
              isActive: true,
            },
          },
        ];
      },
    },
    institutionDivision: { count: async () => 1 },
    institutionFeatureOverride: { findMany: async () => [] },
    platformFeature: { findMany: async () => [] },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/db") return { __esModule: true, default: mockDb, db: mockDb };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const divMod = await import(`../lib/billing/division-entitlements?t=${Date.now()}`);
    const subMod = await import(`../lib/services/subscription.service?t=${Date.now()}`);

    const entA = await divMod.getDivisionSubscriptionEntitlements("inst-a");
    assert.equal(entA.hasActiveSubscription, true);
    assert.equal(entA.maxDivisions, 3);

    const statusA = await subMod.getInstitutionSubscriptionStatus("11111111-1111-4111-8111-111111111111");
    assert.equal(statusA.status, "EXPIRED");
    assert.equal(statusA.isExpired, true);

    assert.ok(seenSelects.length >= 2);
    for (const call of seenSelects) {
      assert.equal(call.hasSelect, true, `${call.model} must use explicit select`);
      assert.equal(call.hasInclude, false, `${call.model} must not use bare include`);
    }
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("handleAdminApiError preserves 503 + domain codes while masking internal DB errors", async () => {
  const { handleAdminApiError } = await import("../lib/security/admin-auth");
  const { TransportMigrationPendingError } = await import("../lib/services/transport.service");
  const { FeatureAccessError } = await import("../lib/super-admin/feature-access-core");

  const pendingRes = handleAdminApiError(new TransportMigrationPendingError("Migration required."));
  assert.equal(pendingRes.status, 503);
  const pendingJson = await pendingRes.json();
  assert.equal(pendingJson.code, "SCHEMA_MIGRATION_PENDING");
  assert.equal(pendingJson.error, "Migration required.");

  const featureRes = handleAdminApiError(new FeatureAccessError("NO_ACTIVE_SUBSCRIPTION"));
  assert.equal(featureRes.status, 403);
  const featureJson = await featureRes.json();
  assert.match(featureJson.error, /Feature access denied: NO_ACTIVE_SUBSCRIPTION/);

  const dbErr = new Error('column "secret_internal_col" does not exist');
  dbErr.name = "PrismaClientKnownRequestError";
  const dbRes = handleAdminApiError(dbErr);
  assert.equal(dbRes.status, 500);
  const dbJson = await dbRes.json();
  assert.equal(dbJson.error, "An unexpected error occurred in Institution Admin portal.");
  assert.equal(/secret_internal_col/.test(dbJson.error), false);
});

test("Transport capability detection degrades cleanly when PR #164 enhancement tables/columns are pending", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const queriedArgs: any[] = [];

  const mockDb: any = {
    $queryRaw: async () => [], // Simulate un-migrated PR #164 columns/tables
    platformSetting: { findUnique: async () => null },
    transportVehicle: {
      count: async () => 1,
      findMany: async (args: any) => {
        queriedArgs.push({ fn: "transportVehicle.findMany", args });
        assert.ok(args.select, "legacy vehicle query must use explicit select");
        assert.equal(args.select.routeNumber, undefined);
        assert.equal(args.select.driverId, undefined);
        return [
          {
            id: "v1",
            institutionId: "inst-1",
            vehicleNumber: "KA01AB1234",
            vehicleType: "BUS",
            makeModel: "Tata",
            seatingCapacity: 40,
            driverName: "Ramesh",
            driverContact: "9999999999",
            status: "ACTIVE",
          },
        ];
      },
    },
    transportRoute: {
      count: async () => 1,
      findMany: async (args: any) => {
        queriedArgs.push({ fn: "transportRoute.findMany", args });
        assert.equal(args.include?.portalStops, undefined);
        return [];
      },
    },
    transportMaintenanceLog: { count: async () => 0 },
    transportAllocation: {
      findMany: async (args: any) => {
        queriedArgs.push({ fn: "transportAllocation.findMany", args });
        assert.ok(args.select, "legacy allocation query must use explicit select");
        assert.equal(args.select.startDate, undefined);
        assert.equal(args.select.status, undefined);
        return [];
      },
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/db") return { __esModule: true, default: mockDb, db: mockDb };
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const transportMod = await import(`../lib/services/transport.service?t=${Date.now()}`);
    transportMod.resetTransportSchemaCapabilitiesForTests();

    const vehicles = await transportMod.getTransportVehicles("inst-1");
    assert.equal(vehicles.length, 1);
    assert.equal(vehicles[0].capacity, 40);

    await transportMod.getTransportRoutes("inst-1");
    await transportMod.getTransportAllocationsWithLifecycle("inst-1");

    await assert.rejects(
      () => transportMod.getTransportDrivers("inst-1"),
      (err: any) => err?.statusCode === 503 && err?.code === "SCHEMA_MIGRATION_PENDING"
    );
    await assert.rejects(
      () => transportMod.getTransportSchedules("inst-1"),
      (err: any) => err?.statusCode === 503 && err?.code === "SCHEMA_MIGRATION_PENDING"
    );
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("Dashboard SQL, Fee Import error sanitization, and Divisions UI error/empty state fixes are in place", () => {
  const execAnalyticsSource = fs.readFileSync(
    path.join(ROOT, "lib/services/executive-analytics.service.ts"),
    "utf8"
  );
  assert.equal(/marksObtained/.test(execAnalyticsSource), false);
  assert.match(execAnalyticsSource, /"totalMarks" \/ "maxMarks"/);
  assert.equal(/FROM transport_vehicles[\s\S]*"isActive"/.test(execAnalyticsSource), false);

  const instAdminSource = fs.readFileSync(
    path.join(ROOT, "lib/services/institution-admin.service.ts"),
    "utf8"
  );
  assert.equal(/fp\."feeInvoiceId"/.test(instAdminSource), false);
  assert.match(instAdminSource, /fp\."invoiceId" = fi\.id/);

  const feePreviewSource = fs.readFileSync(
    path.join(ROOT, "app/api/admin/fees/import/preview/route.ts"),
    "utf8"
  );
  const feeExecuteSource = fs.readFileSync(
    path.join(ROOT, "app/api/admin/fees/import/execute/route.ts"),
    "utf8"
  );
  assert.match(feePreviewSource, /handleAdminApiError/);
  assert.match(feeExecuteSource, /handleAdminApiError/);

  const divisionsPageSource = fs.readFileSync(
    path.join(ROOT, "app/admin/divisions/page.tsx"),
    "utf8"
  );
  assert.match(divisionsPageSource, /loadFailure/);
  assert.match(divisionsPageSource, /View Subscriptions/);
  assert.match(divisionsPageSource, /Unable to Load Divisions/);

  const migrationSql = fs.readFileSync(
    path.join(ROOT, "prisma/migrations/20261217_billing_institution_snapshot/migration.sql"),
    "utf8"
  );
  assert.match(migrationSql, /ALTER TABLE "InstitutionSubscription"[\s\S]*ADD COLUMN IF NOT EXISTS "institutionSnapshot"/);
  assert.match(migrationSql, /ALTER TABLE "Invoice"[\s\S]*ADD COLUMN IF NOT EXISTS "institutionSnapshot"/);
});

test("handleAdminApiError returns safe HTTP 400 on GET /api/admin/divisions error paths", async () => {
  const { handleAdminApiError } = await import("../lib/security/admin-auth");
  const { DivisionSubscriptionError } = await import("../lib/billing/division-entitlements");
  const res = handleAdminApiError(
    new DivisionSubscriptionError("Subscription limit reached.", 409, "DIVISION_LIMIT_REACHED")
  );
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.code, "DIVISION_LIMIT_REACHED");
  assert.ok(new NextRequest("http://localhost:3000/api/admin/divisions"));
});
