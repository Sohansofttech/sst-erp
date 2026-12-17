import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";

const INST = "88888888-8888-4888-8888-888888888888";

const MOCKED_MODULES = [
  "@/lib/db",
  "@/lib/security/admin-auth",
  "@/lib/security/rbac",
  "@/lib/security/support-access",
  "@/lib/super-admin/feature-access",
  "@/lib/services/institution-admin.service",
  "@/lib/services/transport.service",
];

const ROUTE_MODULE = "../app/api/admin/transport/route.ts";

function installModuleMock(name: string, exportsObj: any) {
  const resolved = require.resolve(name);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj } as any;
}

// Runs a test body with fully isolated mocks: the original Module._load and all
// touched require.cache entries are saved and restored in a finally block.
async function withIsolatedMocks(featureAllowed: boolean, body: (loadRoute: () => any) => Promise<void>) {
  const originalLoad = (Module as any)._load;
  const savedCache: Record<string, any> = {};
  const touched = [...MOCKED_MODULES.map((m) => require.resolve(m)), require.resolve(ROUTE_MODULE)];
  for (const key of touched) {
    savedCache[key] = require.cache[key];
    delete require.cache[key];
  }

  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (request === "server-only") return {};
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    installModuleMock("@/lib/db", { __esModule: true, default: {}, db: {} });
    installModuleMock("@/lib/security/admin-auth", {
      resolveAdminContext: async () => ({ institutionId: INST }),
      requireActiveSubscription: async () => ({ institutionId: INST, userId: "u1" }),
      handleAdminApiError: (e: any) => {
        const status = e?.statusCode || 500;
        return { status, json: async () => ({ success: false, error: e?.message }) };
      },
    });
    installModuleMock("@/lib/security/rbac", {
      PERMISSIONS: { TRANSPORT_READ: "TRANSPORT_READ", TRANSPORT_WRITE: "TRANSPORT_WRITE" },
    });
    installModuleMock("@/lib/security/support-access", {
      requireReadReq: async () => {},
      requireWriteReq: async () => {},
    });
    installModuleMock("@/lib/super-admin/feature-access", {
      requireInstitutionFeatureAccess: async () => {
        if (!featureAllowed) {
          const err: any = new Error("Feature access denied: FEATURE_UNAVAILABLE");
          err.statusCode = 403;
          throw err;
        }
        return { allowed: true, limit: null, reason: "PLAN_ENTITLEMENT" };
      },
    });
    installModuleMock("@/lib/services/institution-admin.service", {
      getTransportAllocations: async () => [],
      getTransportCatalog: async () => [],
      getTransportMaintenance: async () => [],
      createTransportAllocation: async () => ({ id: "a1" }),
      deleteTransportAllocation: async () => ({ id: "a1" }),
      saveTransportCatalogItem: async () => ({ routeNumber: "R1" }),
      createTransportMaintenanceRecord: async () => ({ id: "m1" }),
    });
    installModuleMock("@/lib/services/transport.service", {
      getTransportVehicles: async () => [],
      saveTransportVehicle: async () => ({ vehicleNumber: "V1" }),
      getTransportRoutes: async () => [],
      computeVehicleExpiryAlerts: () => [],
      updateTransportMaintenanceStatus: async () => ({ id: "m1", status: "COMPLETED" }),
      getRouteStudentRosters: async () => [],
    });

    const loadRoute = () => require(ROUTE_MODULE);
    await body(loadRoute);
  } finally {
    (Module as any)._load = originalLoad;
    for (const key of touched) {
      if (savedCache[key]) require.cache[key] = savedCache[key];
      else delete require.cache[key];
    }
  }
}

function makeReq(method: string, body?: any, query?: string) {
  return {
    method,
    nextUrl: { searchParams: new URLSearchParams(query || "") },
    json: async () => body || {},
  } as any;
}

test("GET denies without TRANSPORT entitlement", async () => {
  await withIsolatedMocks(false, async (loadRoute) => {
    const res = await loadRoute().GET(makeReq("GET"));
    assert.equal(res.status, 403);
  });
});

test("GET allows with TRANSPORT entitlement", async () => {
  await withIsolatedMocks(true, async (loadRoute) => {
    const res = await loadRoute().GET(makeReq("GET"));
    assert.equal(res.status, 200);
  });
});

test("POST denies without TRANSPORT entitlement", async () => {
  await withIsolatedMocks(false, async (loadRoute) => {
    const res = await loadRoute().POST(makeReq("POST", { type: "MAINTENANCE", vehicleNumber: "V1", summary: "s" }));
    assert.equal(res.status, 403);
  });
});

test("POST allows with TRANSPORT entitlement", async () => {
  await withIsolatedMocks(true, async (loadRoute) => {
    const res = await loadRoute().POST(makeReq("POST", { type: "MAINTENANCE", vehicleNumber: "V1", summary: "s" }));
    assert.equal(res.status, 200);
  });
});

test("DELETE denies without TRANSPORT entitlement", async () => {
  await withIsolatedMocks(false, async (loadRoute) => {
    const res = await loadRoute().DELETE(makeReq("DELETE", undefined, "id=a1"));
    assert.equal(res.status, 403);
  });
});

test("DELETE allows with TRANSPORT entitlement", async () => {
  await withIsolatedMocks(true, async (loadRoute) => {
    const res = await loadRoute().DELETE(makeReq("DELETE", undefined, "id=a1"));
    assert.equal(res.status, 200);
  });
});

test("requireInstitutionFeatureAccess unseeded catalogue falls back cleanly only for valid active subscriptions", async () => {
  const originalLoad = (Module as any)._load;
  const savedCache: Record<string, any> = {};
  const featureModPath = require.resolve("../lib/super-admin/feature-access");
  const coreModPath = require.resolve("../lib/super-admin/feature-access-core");
  const subGuardPath = require.resolve("@/lib/security/subscription-guard");
  const dbPath = require.resolve("@/lib/db");
  for (const k of [featureModPath, coreModPath, subGuardPath, dbPath]) {
    savedCache[k] = require.cache[k];
    delete require.cache[k];
  }
  (Module as any)._load = function (request: string, parent: any, isMain: boolean) {
    if (request === "server-only") return {};
    return originalLoad.call(this, request, parent, isMain);
  };

  let mockFeature: any = null;
  let mockTotalFeatures = 0;
  let mockSub: any = {
    status: "TRIALING",
    startsAt: new Date(Date.now() - 1000),
    endsAt: new Date(Date.now() + 86400_000),
    plan: { code: "TRIAL", name: "Trial", isActive: true, features: [], _count: { features: 0 } },
  };
  let mockOverride: any = null;
  let mockTotalPlanFeatures = 0;
  let mockCountThrows = false;
  let subExpired = false;

  try {
    installModuleMock("@/lib/db", {
      __esModule: true,
      default: {
        platformFeature: {
          findUnique: async () => mockFeature,
          count: async () => {
            if (mockCountThrows) throw new Error("DB unavailable");
            return mockTotalFeatures;
          },
        },
        institutionSubscription: { findFirst: async () => mockSub },
        institutionFeatureOverride: { findUnique: async () => mockOverride },
        planFeature: {
          count: async () => {
            if (mockCountThrows) throw new Error("DB unavailable");
            return mockTotalPlanFeatures;
          },
        },
      },
    });
    installModuleMock("@/lib/security/subscription-guard", {
      assertActiveSubscription: async () => {
        if (subExpired) throw new Error("Subscription expired");
        return { allowed: true, status: "TRIALING" };
      },
    });

    const featureAccess = require(featureModPath);
    // 1. Catalogue empty (0 features, 0 plan features) + active TRIALING subscription -> permitted
    const ok = await featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT");
    assert.equal(ok.allowed, true);

    // 2. Catalogue partially seeded (> 0 features) while TRANSPORT is missing -> denied FEATURE_UNAVAILABLE
    mockTotalFeatures = 5;
    await assert.rejects(
      () => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"),
      /FEATURE_UNAVAILABLE/,
    );
    mockTotalFeatures = 0;

    // 3. Restricted BASIC/STARTER plan stays denied even when catalogue is completely unseeded
    mockSub = {
      status: "ACTIVE",
      startsAt: new Date(Date.now() - 1000),
      endsAt: null,
      plan: { code: "BASICSST-1113", name: "Basic", isActive: true, features: [], _count: { features: 0 } },
    };
    await assert.rejects(
      () => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"),
      /NOT_INCLUDED_IN_PLAN/,
    );

    // 4. Plan matrix exists elsewhere (totalPlanFeatures > 0): even TRIAL omitting TRANSPORT stays denied
    mockFeature = { id: "f-tr", isAvailable: true };
    mockTotalFeatures = 1;
    mockTotalPlanFeatures = 3;
    mockSub = {
      status: "TRIALING",
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 86400_000),
      plan: { code: "TRIAL", name: "Trial", isActive: true, features: [], _count: { features: 0 } },
    };
    await assert.rejects(
      () => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"),
      /NOT_INCLUDED_IN_PLAN/,
    );
    mockTotalFeatures = 0;
    mockTotalPlanFeatures = 0;

    // 5. Database count errors fail closed rather than granting fallback access
    mockFeature = null;
    mockCountThrows = true;
    await assert.rejects(() => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"), /DB unavailable/);
    mockCountThrows = false;

    // 6. Globally disabled feature -> still denied
    mockFeature = { id: "f-tr", isAvailable: false };
    mockTotalFeatures = 1;
    await assert.rejects(
      () => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"),
      /FEATURE_UNAVAILABLE/,
    );

    // 7. Institution override disabled -> denied INSTITUTION_DISABLED
    mockFeature = { id: "f-tr", isAvailable: true };
    mockOverride = { enabled: false, expiresAt: null };
    await assert.rejects(
      () => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"),
      /INSTITUTION_DISABLED/,
    );

    // 8. Expired subscription lifecycle throws even if row status not flipped
    mockFeature = null;
    mockTotalFeatures = 0;
    mockOverride = null;
    subExpired = true;
    await assert.rejects(() => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"), /Subscription expired/);
    subExpired = false;

    // 9. Missing/inactive subscription when catalogue empty -> denied NO_ACTIVE_SUBSCRIPTION
    mockSub = null;
    await assert.rejects(
      () => featureAccess.requireInstitutionFeatureAccess(INST, "TRANSPORT"),
      /NO_ACTIVE_SUBSCRIPTION/,
    );
  } finally {
    (Module as any)._load = originalLoad;
    for (const k of [featureModPath, coreModPath, subGuardPath, dbPath]) {
      if (savedCache[k]) require.cache[k] = savedCache[k];
      else delete require.cache[k];
    }
  }
});