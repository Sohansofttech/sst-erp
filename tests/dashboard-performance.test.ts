import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";

const INST = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

test("getDashboardMetrics runs its queries concurrently and stays tenant-scoped", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  let active = 0;
  let maxActive = 0;
  let auditOverlap = false;
  let elapsed = 0;
  const seenInstitutions = new Set<string>();

  const dbStub: any = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(" ");
      const institutionId = values[0] as string;
      seenInstitutions.add(institutionId);
      active += 1;
      maxActive = Math.max(maxActive, active);
      const overlappedAtStart = active > 1;
      try {
        await delay(10);
        if (sql.includes("audit_logs") && overlappedAtStart) auditOverlap = true;
        if (sql.includes("academic_years")) return [{ id: "ay", name: "2026-27" }];
        return [{
          count: 0, active_count: 0, current_term_count: 0, prior_term_count: 0,
          total: 0, total_paid: 0, total_invoiced: 0, total_collected: 0,
          pending_due: 0, overdue_due: 0, countable: 0, attended_credits: 0,
          submitted: 0, approved: 0, enrolled: 0,
        }];
      } finally {
        active -= 1;
      }
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: dbStub };
    if (request.includes("subscription.service")) {
      return { getInstitutionSubscriptionStatus: async () => ({ status: "ACTIVE" }) };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const svc: any = await import("../lib/services/institution-admin.service");
    const start = Date.now();
    const result = await svc.getDashboardMetrics(INST);
    elapsed = Date.now() - start;

    assert.equal(result.connected, true, "metrics resolved");
    assert.deepEqual([...seenInstitutions], [INST], "every query filtered by the requested institution");
    assert.ok(maxActive >= 8, `queries overlapped (max concurrent=${maxActive})`);
    assert.equal(auditOverlap, true, "audit query overlapped the metric batch (no sequential tail)");
    // 16+ queries at 10ms each would be >=160ms sequentially; parallel should be far less.
    assert.ok(elapsed < 120, `parallel batch faster than sequential (${elapsed}ms)`);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("multi-division dashboard uses grouped queries and never cross-tenant data", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const groupByCalls: any[] = [];
  let countCalls = 0;

  const divisions = [
    { id: "d1", name: "Primary", code: "P", slug: "p", type: "SCHOOL", status: "ACTIVE", logoUrl: null, academicSettings: null },
    { id: "d2", name: "Secondary", code: "S", slug: "s", type: "SCHOOL", status: "ACTIVE", logoUrl: null, academicSettings: null },
  ];

  const dbStub: any = {
    institutionDivision: { findMany: async () => divisions },
    student: {
      groupBy: async (args: any) => { groupByCalls.push(args); return [{ currentDivisionId: "d1", _count: { _all: 5 } }]; },
      count: async () => { countCalls += 1; return 0; },
    },
    class: {
      groupBy: async (args: any) => { groupByCalls.push(args); return [{ divisionId: "d1", _count: { _all: 2 } }]; },
      count: async () => { countCalls += 1; return 0; },
    },
    staffDivisionAssignment: {
      groupBy: async (args: any) => { groupByCalls.push(args); return [{ divisionId: "d1", _count: { _all: 3 } }]; },
      count: async () => { countCalls += 1; return 0; },
    },
    feeInvoice: {
      groupBy: async (args: any) => { groupByCalls.push(args); return [{ divisionId: "d1", _sum: { paidAmount: 1000 } }]; },
      aggregate: async () => { countCalls += 1; return { _sum: { paidAmount: 0 } }; },
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db") return { __esModule: true, default: dbStub };
    if (request === "@/lib/security/division-context") {
      return { resolveDivisionContext: async () => ({ institutionId: INST, isInstitutionWideAdmin: true, permittedDivisionIds: [], activeDivisionId: null }) };
    }
    if (request === "@/lib/security/support-access") {
      return { requireReadReq: async () => {}, requireWriteReq: async () => {} };
    }
    if (request === "@/lib/security/admin-auth") {
      return { handleAdminApiError: (e: any) => ({ error: e?.message }) };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const mod: any = await import("../app/api/admin/dashboard/multi-division/route");
    const res = await mod.GET({} as any);
    const body = await res.json();

    assert.equal(body.success, true);
    assert.equal(groupByCalls.length, 4, "exactly 4 grouped queries (not 4 per division)");
    assert.equal(countCalls, 0, "no per-division count/aggregate queries");
    for (const call of groupByCalls) {
      assert.equal(call.where.institutionId, INST, "grouped queries are institution-scoped");
    }
    assert.equal(body.data.totals.totalActiveStudents, 5);
    assert.equal(body.data.totals.totalFeesCollected, 1000);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("getDashboardMetrics students query does not filter by currentDivisionId", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const capturedSql: string[] = [];

  const dbStub: any = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(" ");
      capturedSql.push(sql);
      return [{ count: 241, active_count: 241, current_term_count: 0, prior_term_count: 0 }];
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: dbStub };
    if (request.includes("subscription.service")) {
      return { getInstitutionSubscriptionStatus: async () => ({ status: "ACTIVE" }) };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const svc: any = await import("../lib/services/institution-admin.service");

    // Called WITH a divisionId (the scenario that previously returned 0)
    const result = await svc.getDashboardMetrics(INST, "test-correlation", "d1-division-uuid");

    assert.equal(result.connected, true);
    assert.equal(result.stats.totalStudents, 241, "total students should be 241 regardless of division filter");
    assert.equal(result.stats.activeStudents, 241, "active students should be 241");

    const studentsSql = capturedSql.find((s) => s.includes("FROM students"));
    assert.ok(studentsSql, "students query was captured");
    assert.ok(!studentsSql.includes("currentDivisionId"), "students query must NOT filter by currentDivisionId");
    assert.ok(!studentsSql.includes("OR status IS NULL"), "active_count must not include OR status IS NULL");
    assert.ok(studentsSql.includes("status = 'ACTIVE'"), "active_count must use status = 'ACTIVE'");
    assert.ok(studentsSql.includes(`"institutionId" = ${INST}`), "students query must be institution-scoped");
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});

test("getDashboardMetrics returns consistent student count with and without divisionId", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const results: any[] = [];

  const dbStub: any = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join(" ");
      if (sql.includes("FROM students")) {
        results.push({ sql, hasDivisionFilter: sql.includes("currentDivisionId") });
      }
      return [{ count: 241, active_count: 241, current_term_count: 0, prior_term_count: 0 }];
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: dbStub };
    if (request.includes("subscription.service")) {
      return { getInstitutionSubscriptionStatus: async () => ({ status: "ACTIVE" }) };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const svc: any = await import("../lib/services/institution-admin.service");

    // Without divisionId
    await svc.getDashboardMetrics(INST, "corr-1", undefined);
    // With divisionId
    await svc.getDashboardMetrics(INST, "corr-2", "some-division-id");

    assert.equal(results.length, 2, "two student queries captured");
    for (const r of results) {
      assert.equal(r.hasDivisionFilter, false, "student query must not include currentDivisionId filter");
    }
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});