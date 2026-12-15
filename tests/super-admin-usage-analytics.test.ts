import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { resolveDashboardDateRange } from "../lib/super-admin/date-range";

test("usage analytics derives KPI totals and capacity from scoped aggregate records", async () => {
  const originalLoad = Reflect.get(Module, "_load");
  const studentQueries: Record<string, unknown>[] = [];
  let metricCountWhere: Record<string, unknown> | undefined;
  let storageWhere: Record<string, unknown> | undefined;
  let storageFails = false;
  const rawQueries: string[] = [];
  const db = {
    platformInstitution: {
      findMany: async () => [
        {
          id: "institution-1",
          name: "North Institute",
          subscriptions: [{ plan: { name: "Growth", studentLimit: 10, storageLimitMb: BigInt(512) } }],
        },
        {
          id: "institution-2",
          name: "South Institute",
          subscriptions: [],
        },
      ],
    },
    student: {
      groupBy: async (query: Record<string, unknown>) => {
        studentQueries.push(query);
        const where = query.where as Record<string, unknown>;
        if (where.currentAcademicYearId === "year-1") {
          return [{ institutionId: "institution-1", _count: { _all: 9 } }];
        }
        return [
          { institutionId: "institution-1", _count: { _all: 9 } },
          { institutionId: "institution-2", _count: { _all: 3 } },
        ];
      },
    },
    institutionSubscription: {
      groupBy: async () => [{ planId: "plan-1", _count: { _all: 2 } }],
    },
    subscriptionPlan: {
      findMany: async () => [{ id: "plan-1", name: "Growth" }],
    },
    institutionUsageMetric: {
      count: async ({ where }: { where: Record<string, unknown> }) => {
        metricCountWhere = where;
        return 0;
      },
    },
    institutionStorageUsage: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        storageWhere = where;
        if (storageFails) {
          const error = new Error("The table `public.InstitutionStorageUsage` does not exist.");
          Object.assign(error, { code: "P2021" });
          throw error;
        }
        return [{ institutionId: "institution-1", usedBytes: BigInt(1048576) }];
      },
    },
    academicYear: {
      findMany: async () => [{ id: "year-1", name: "2026-27", isCurrent: true }],
    },
    $queryRaw: async (query: { sql: string }) => {
      rawQueries.push(query.sql);
      return query.sql.includes("InstitutionUsageMetric")
        ? []
        : [{ bucket: new Date("2026-06-01T00:00:00.000Z"), value: BigInt(2) }];
    },
  };

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/super-admin/prisma") return { prisma: db };
    if (request === "next/link") return { __esModule: true, default: () => null };
    if (request === "lucide-react") return new Proxy({}, { get: () => () => null });
    if (request === "@/components/super-admin/kpi-card") return { SuperAdminKpiCard: () => null };
    if (request === "@/lib/super-admin/performance") {
      return { measureSuperAdminDb: (_id: string, _name: string, run: () => Promise<unknown>) => run() };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  try {
    const { getSuperAdminUsageAnalytics } = await import("../lib/super-admin/usage-analytics");
    const dateRange = resolveDashboardDateRange({
      from: "2026-01-01",
      to: "2026-12-01",
      range: "custom",
    });
    assert.equal(dateRange.valid, true);
    if (!dateRange.valid) return;

    const result = await getSuperAdminUsageAnalytics(
      {
        institutionId: "institution-1",
        academicYearId: "year-1",
        search: "",
        page: 1,
        sort: "students",
        direction: "desc",
        from: dateRange.from,
        until: dateRange.until,
        studentTrendFrom: new Date("2026-01-01T00:00:00.000Z"),
        studentTrendUntil: new Date("2027-01-01T00:00:00.000Z"),
        correlationId: "usage-test",
      },
      dateRange,
    );

    assert.equal(result.totalInstitutions, 2);
    assert.equal(result.totalStudents, 9);
    assert.equal(result.activeSubscriptions, 2);
    assert.equal(result.recordedUsageEvents, 0);
    assert.equal(result.storageTotalMb, 1);
    assert.equal(result.approachingCapacity, 1);
    assert.deepEqual(result.subscriptionDistribution, [{ label: "Growth", value: 2 }]);
    assert.equal(result.rows[0].utilization, 90);
    assert.equal(result.rows[0].storageConsumedMb, 1);
    assert.equal(result.rows[0].storageQuotaMb, "512");
    assert.equal(result.hasUsageMeasurements, false);
    assert.ok(studentQueries[0].where);
    assert.deepEqual(studentQueries[0].where, {
      institutionId: "institution-1",
      currentAcademicYearId: "year-1",
    });
    assert.deepEqual(metricCountWhere, {
      institution: { archivedAt: null },
      institutionId: "institution-1",
      measuredAt: { gte: dateRange.from, lt: dateRange.until },
    });
    assert.deepEqual(storageWhere, {
      institution: { archivedAt: null },
      institutionId: "institution-1",
    });
    const registrationTrendQuery = rawQueries.find((query) => query.includes('"Student"'));
    assert.ok(registrationTrendQuery);
    assert.ok(!registrationTrendQuery.includes("currentAcademicYearId"));

    const staleAcademicYearResult = await getSuperAdminUsageAnalytics(
      {
        institutionId: "institution-1",
        academicYearId: "stale-year-id",
        search: "",
        page: 1,
        sort: "students",
        direction: "desc",
        from: dateRange.from,
        until: dateRange.until,
        studentTrendFrom: new Date("2026-01-01T00:00:00.000Z"),
        studentTrendUntil: new Date("2027-01-01T00:00:00.000Z"),
        correlationId: "usage-stale-year-test",
      },
      dateRange,
    );
    assert.equal(staleAcademicYearResult.selectedAcademicYearId, undefined);
    assert.equal(staleAcademicYearResult.totalStudents, 9);
    assert.deepEqual(studentQueries[2].where, {
      institutionId: "institution-1",
    });

    storageFails = true;
    const storageUnavailableResult = await getSuperAdminUsageAnalytics(
      {
        institutionId: "institution-1",
        academicYearId: "year-1",
        search: "",
        page: 1,
        sort: "students",
        direction: "desc",
        from: dateRange.from,
        until: dateRange.until,
        studentTrendFrom: new Date("2026-01-01T00:00:00.000Z"),
        studentTrendUntil: new Date("2027-01-01T00:00:00.000Z"),
        correlationId: "usage-missing-storage-table-test",
      },
      dateRange,
    );
    assert.equal(storageUnavailableResult.storageUnavailable, "missing-table");
    assert.equal(storageUnavailableResult.storageTotalMb, null);
    assert.equal(storageUnavailableResult.rows[0].storageConsumedMb, null);
    assert.equal(storageUnavailableResult.totalInstitutions, 2);
    assert.equal(storageUnavailableResult.totalStudents, 9);
    assert.equal(storageUnavailableResult.activeSubscriptions, 2);
    assert.equal(storageUnavailableResult.approachingCapacity, 1);

    const { UsageAnalyticsDashboard } = await import("../components/super-admin/usage-analytics-dashboard");
    const dashboard = UsageAnalyticsDashboard({
      usage: storageUnavailableResult,
      filters: {
        institutionId: "institution-1",
        academicYearId: "year-1",
        from: dateRange.fromStr,
        to: dateRange.toStr,
        search: "",
      },
      filterError: null,
    });
    const renderedPage = JSON.stringify(dashboard);
    assert.match(renderedPage, /InstitutionStorageUsage table is missing/);
    assert.match(renderedPage, /N\/A/);
    assert.match(renderedPage, /Institution student capacity/);
  } finally {
    Reflect.set(Module, "_load", originalLoad);
  }
});
