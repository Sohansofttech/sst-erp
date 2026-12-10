import assert from "node:assert/strict";
import { test } from "node:test";
import Module, { createRequire } from "node:module";
import { NextRequest } from "next/server";

const ROUTE_MODULE = "../app/api/admin/academics/academic-years/route.ts";
const INSTITUTION_ID = "88888888-8888-4888-8888-888888888888";
const requireModule = createRequire(import.meta.url);
type AcademicYearRoute = { DELETE(request: NextRequest): Promise<Response> };
type RouteCalls = {
  termsDeleted: boolean;
  yearDeleted: boolean;
  cacheInvalidated: boolean;
  scopedLookup: unknown[];
};
type ModuleLoader = {
  _load: (this: unknown, request: string, parent: unknown, isMain: boolean) => unknown;
};
const moduleLoader = Module as unknown as ModuleLoader;

async function withMockedRoute(
  year: { isCurrent: boolean } | null,
  body: (route: AcademicYearRoute, calls: RouteCalls) => Promise<void>,
) {
  const originalLoad = moduleLoader._load;
  const routePath = requireModule.resolve(ROUTE_MODULE);
  const priorRoute = requireModule.cache[routePath];
  delete requireModule.cache[routePath];

  const calls = { termsDeleted: false, yearDeleted: false, cacheInvalidated: false, scopedLookup: [] as unknown[] };
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join("");
      if (query.includes("to_regclass")) return [{ tbl: "academic_terms" }];
      calls.scopedLookup = values;
      return year ? [year] : [];
    },
    $executeRawUnsafe: async () => {
      calls.termsDeleted = true;
      return 1;
    },
    academicYear: {
      deleteMany: async () => {
        calls.yearDeleted = true;
        return { count: 1 };
      },
    },
  };
  const dbMock = { $transaction: async (callback: (value: typeof tx) => unknown) => callback(tx) };
  const serviceMock = { adminAcademicYearsCache: { delete: () => { calls.cacheInvalidated = true; } } };
  const authMock = {
    resolveAdminContext: async () => ({ institutionId: INSTITUTION_ID }),
    handleAdminApiError: (error: Error & { statusCode?: number }) =>
      Response.json({ success: false, error: error.message }, { status: error.statusCode || 500 }),
  };
  const supportMock = { requireWriteReq: async () => {} };

  moduleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === "server-only") return {};
    if (request === "@/lib/db") return { __esModule: true, default: dbMock };
    if (request === "@/lib/security/admin-auth") return authMock;
    if (request === "@/lib/security/support-access") return supportMock;
    if (request === "@/lib/services/institution-admin.service") return serviceMock;
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    await body(requireModule(ROUTE_MODULE) as AcademicYearRoute, calls);
  } finally {
    moduleLoader._load = originalLoad;
    delete requireModule.cache[routePath];
    if (priorRoute) requireModule.cache[routePath] = priorRoute;
  }
}

function makeDeleteRequest() {
  return new NextRequest(
    `http://localhost/api/admin/academics/academic-years?id=year-1`,
    { method: "DELETE" },
  );
}

test("DELETE rejects the active academic year before removing terms or the year", async () => {
  await withMockedRoute({ isCurrent: true }, async (route, calls) => {
    const response = await route.DELETE(makeDeleteRequest());
    const result = await response.json();

    assert.equal(response.status, 409);
    assert.match(result.error, /active academic year cannot be deleted/i);
    assert.deepEqual(calls.scopedLookup, ["year-1", INSTITUTION_ID]);
    assert.equal(calls.termsDeleted, false);
    assert.equal(calls.yearDeleted, false);
    assert.equal(calls.cacheInvalidated, false);
  });
});

test("DELETE allows an inactive academic year and invalidates its cache", async () => {
  await withMockedRoute({ isCurrent: false }, async (route, calls) => {
    const response = await route.DELETE(makeDeleteRequest());
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.success, true);
    assert.deepEqual(calls.scopedLookup, ["year-1", INSTITUTION_ID]);
    assert.equal(calls.termsDeleted, true);
    assert.equal(calls.yearDeleted, true);
    assert.equal(calls.cacheInvalidated, true);
  });
});

test("DELETE does not remove records for a year outside the authenticated institution", async () => {
  await withMockedRoute(null, async (route, calls) => {
    const response = await route.DELETE(makeDeleteRequest());
    const result = await response.json();

    assert.equal(response.status, 404);
    assert.match(result.error, /not found or access denied/i);
    assert.deepEqual(calls.scopedLookup, ["year-1", INSTITUTION_ID]);
    assert.equal(calls.termsDeleted, false);
    assert.equal(calls.yearDeleted, false);
    assert.equal(calls.cacheInvalidated, false);
  });
});
