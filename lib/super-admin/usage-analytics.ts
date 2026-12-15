import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/super-admin/prisma";
import { measureSuperAdminDb } from "@/lib/super-admin/performance";
import type { DateRangeResolution } from "@/lib/super-admin/date-range";
import { isInternalTestSubscriptionPlan } from "@/lib/subscriptions/plan-availability";

type UsageFilters = {
  institutionId?: string;
  academicYearId?: string;
  search: string;
  page: number;
  sort: "institution" | "students" | "capacity" | "utilization";
  direction: "asc" | "desc";
  from: Date;
  until: Date;
  studentTrendFrom: Date;
  studentTrendUntil: Date;
  correlationId: string;
};

function monthBuckets(from: Date, until: Date) {
  const buckets: { start: Date; label: string; value: number }[] = [];
  let cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const finalMonth = new Date(Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), 1));
  while (cursor <= finalMonth && buckets.length < 48) {
    buckets.push({
      start: cursor,
      label: cursor.toLocaleDateString("en-IN", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC",
      }),
      value: 0,
    });
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return buckets;
}

function readGroupedCount(count: unknown): number {
  if (
    typeof count !== "object" ||
    count === null ||
    !("_all" in count) ||
    typeof count._all !== "number"
  ) {
    throw new Error("Student count aggregation returned an unexpected result.");
  }
  return count._all;
}

function getStorageUnavailableReason(
  error: unknown,
): "missing-table" | "query-failed" {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2021"
  ) {
    return "missing-table";
  }
  return "query-failed";
}

export async function getSuperAdminUsageAnalytics(
  filters: UsageFilters,
  dateRange: Extract<DateRangeResolution, { valid: true }>,
) {
  const now = new Date();
  const activeSubscriptionWhere = {
    status: "ACTIVE" as const,
    startsAt: { lte: now },
    OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    institution: { archivedAt: null },
    ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
  };
  const metricWhere = {
    measuredAt: { gte: filters.from, lt: filters.until },
    institution: { archivedAt: null },
    ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
  };
  const studentWhere = {
    ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
    ...(filters.academicYearId ? { currentAcademicYearId: filters.academicYearId } : {}),
  };
  const institutionFilter = Prisma.sql`
    AND "institutionId" IN (SELECT "id" FROM "Institution" WHERE "archivedAt" IS NULL)
    ${filters.institutionId ? Prisma.sql`AND "institutionId" = ${filters.institutionId}` : Prisma.empty}
  `;
  const studentInstitutionFilter = filters.institutionId
    ? Prisma.sql`AND s."institutionId" = ${filters.institutionId}`
    : Prisma.empty;
  const studentMonths = monthBuckets(filters.studentTrendFrom, filters.studentTrendUntil);
  const usageMonths = monthBuckets(filters.from, new Date(filters.until.getTime() - 1));

  const storageUsagePromise = measureSuperAdminDb(filters.correlationId, "usage.current_storage", () =>
    prisma.institutionStorageUsage.findMany({
      where: {
        institution: { archivedAt: null },
        ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
      },
      select: {
        institutionId: true,
        usedBytes: true,
      },
    }),
  );
  const [
    [
      institutionRows,
      studentCounts,
      subscriptionGroups,
      usageRecordCount,
      usageTrendRows,
      studentTrendRows,
      academicYears,
    ],
    [storageResult],
  ] = await Promise.all([
    Promise.all([
    measureSuperAdminDb(filters.correlationId, "usage.institutions", () =>
      prisma.platformInstitution.findMany({
        where: { archivedAt: null },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          subscriptions: {
            where: activeSubscriptionWhere,
            orderBy: { startsAt: "desc" },
            take: 1,
            select: {
              plan: {
                select: {
                  name: true,
                  studentLimit: true,
                  storageLimitMb: true,
                },
              },
            },
          },
        },
      }),
    ),
    measureSuperAdminDb(filters.correlationId, "usage.student_counts", () =>
      prisma.student.groupBy({
        by: ["institutionId"],
        where: studentWhere,
        _count: { _all: true },
      }),
    ),
    measureSuperAdminDb(filters.correlationId, "usage.subscription_distribution", async () => {
      const groups = await prisma.institutionSubscription.groupBy({
        by: ["planId"],
        where: activeSubscriptionWhere,
        _count: { _all: true },
      });
      if (groups.length === 0) return [];
      const plans = await prisma.subscriptionPlan.findMany({
        where: { id: { in: groups.map((group) => group.planId) } },
        select: { id: true, code: true, name: true },
      });
      const plansById = new Map(plans.map((plan) => [plan.id, plan]));
      return groups
        .map((group) => ({
          plan: plansById.get(group.planId),
          value: group._count._all,
        }))
        .filter((item) => !item.plan || !isInternalTestSubscriptionPlan(item.plan))
        .map((item) => ({ label: item.plan?.name ?? "Unavailable plan", value: item.value }))
        .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label));
    }),
    measureSuperAdminDb(filters.correlationId, "usage.record_count", () =>
      prisma.institutionUsageMetric.count({ where: metricWhere }),
    ),
    measureSuperAdminDb(filters.correlationId, "usage.monthly_trend", () =>
      prisma.$queryRaw<Array<{ bucket: Date; value: bigint }>>(Prisma.sql`
        SELECT date_trunc('month', "measuredAt" AT TIME ZONE 'UTC') AS bucket, count(*)::bigint AS value
        FROM "InstitutionUsageMetric"
        WHERE "measuredAt" >= ${filters.from}
          AND "measuredAt" < ${filters.until}
          ${institutionFilter}
        GROUP BY bucket
        ORDER BY bucket
      `),
    ),
    measureSuperAdminDb(filters.correlationId, "usage.student_registration_trend", () =>
      prisma.$queryRaw<Array<{ bucket: Date; value: bigint }>>(Prisma.sql`
        WITH months AS (
          SELECT generate_series(
            date_trunc('month', ${filters.studentTrendFrom}::timestamptz AT TIME ZONE 'UTC'),
            date_trunc('month', (${filters.studentTrendUntil}::timestamptz - interval '1 day') AT TIME ZONE 'UTC'),
            interval '1 month'
          ) AS bucket
        )
        SELECT months.bucket, count(s.id)::bigint AS value
        FROM months
        LEFT JOIN "Student" s
          ON s."createdAt" AT TIME ZONE 'UTC' >= months.bucket
          AND s."createdAt" AT TIME ZONE 'UTC' < months.bucket + interval '1 month'
          AND s."institutionId"::text IN (SELECT "id"::text FROM "Institution" WHERE "archivedAt" IS NULL)
          ${studentInstitutionFilter}
        GROUP BY months.bucket
        ORDER BY months.bucket
      `),
    ),
    measureSuperAdminDb(filters.correlationId, "usage.academic_year_options", () =>
      filters.institutionId
        ? prisma.academicYear.findMany({
            where: { institutionId: filters.institutionId },
            orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
            select: { id: true, name: true, isCurrent: true },
          })
        : Promise.resolve([]),
    ),
    ]),
    Promise.allSettled([storageUsagePromise]),
  ]);
  const storageUnavailable = storageResult.status === "rejected"
    ? getStorageUnavailableReason(storageResult.reason)
    : null;
  const storageUsageRows = storageResult.status === "fulfilled" ? storageResult.value : [];
  if (storageResult.status === "rejected") {
    console.warn(
      "[SuperAdmin:UsageAnalytics] Storage measurements are unavailable",
      storageUnavailable,
      storageResult.reason,
    );
  }

  const selectedAcademicYearId =
    filters.academicYearId && academicYears.some((year) => year.id === filters.academicYearId)
      ? filters.academicYearId
      : undefined;
  const resolvedStudentCounts = filters.academicYearId && !selectedAcademicYearId
    ? await measureSuperAdminDb(filters.correlationId, "usage.student_counts.invalid_academic_year", () =>
        prisma.student.groupBy({
          by: ["institutionId"],
          where: {
            ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
          },
          _count: { _all: true },
        }),
      )
    : studentCounts;
  const filteredStudentCountByInstitution = new Map(
    resolvedStudentCounts.map((item) => [item.institutionId, readGroupedCount(item._count)]),
  );
  const storageByInstitution = new Map(
    storageUsageRows.map((usage) => [
      usage.institutionId,
      Number(usage.usedBytes) / (1024 * 1024),
    ]),
  );

  const rows = institutionRows.map((institution) => {
    const subscription = institution.subscriptions[0];
    const registeredStudents = filteredStudentCountByInstitution.get(institution.id) ?? 0;
    const capacity = subscription?.plan.studentLimit ?? null;
    const utilization = capacity !== null && capacity > 0
      ? (registeredStudents / capacity) * 100
      : null;
    const storageMb = storageByInstitution.get(institution.id) ?? null;

    return {
      id: institution.id,
      name: institution.name,
      registeredStudents,
      studentCapacity: capacity,
      utilization,
      activeSubscription: subscription?.plan.name ?? null,
      storageQuotaMb: subscription?.plan.storageLimitMb?.toString() ?? null,
      storageConsumedMb: storageMb,
    };
  });
  const currentInstitutions = filters.institutionId
    ? rows.filter((institution) => institution.id === filters.institutionId)
    : rows;
  const studentTotal = currentInstitutions.reduce((total, institution) => total + institution.registeredStudents, 0);
  const approachingCapacity = currentInstitutions.filter(
    (institution) => institution.utilization !== null && institution.utilization >= 80,
  ).length;
  const storageInstitutions = rows
    .filter((institution) => institution.storageConsumedMb !== null)
    .sort((left, right) => (right.storageConsumedMb ?? 0) - (left.storageConsumedMb ?? 0));
  const storageTotalMb = storageUsageRows.reduce(
    (total, usage) => total + Number(usage.usedBytes) / (1024 * 1024),
    0,
  );
  const activeSubscriptionCount = subscriptionGroups.reduce((total, plan) => total + plan.value, 0);
  const studentTrendByMonth = new Map(
    studentTrendRows.map((row) => [row.bucket.toISOString().slice(0, 7), Number(row.value)]),
  );
  const usageTrendByMonth = new Map(
    usageTrendRows.map((row) => [row.bucket.toISOString().slice(0, 7), Number(row.value)]),
  );
  const studentTrend = studentMonths.map((month) => ({
    label: month.label,
    value: studentTrendByMonth.get(month.start.toISOString().slice(0, 7)) ?? 0,
  }));
  const usageTrend = usageMonths.map((month) => ({
    label: month.label,
    value: usageTrendByMonth.get(month.start.toISOString().slice(0, 7)) ?? 0,
  }));
  const studentDistribution = [...currentInstitutions]
    .filter((institution) => institution.registeredStudents > 0)
    .sort((left, right) => right.registeredStudents - left.registeredStudents || left.name.localeCompare(right.name))
    .slice(0, 10)
    .map((institution) => ({ label: institution.name, value: institution.registeredStudents }));
  const filteredRows = currentInstitutions.filter((institution) =>
    institution.name.toLocaleLowerCase().includes(filters.search.toLocaleLowerCase()),
  );
  const sortDirection = filters.direction === "asc" ? 1 : -1;
  filteredRows.sort((left, right) => {
    if (filters.sort === "institution") {
      return left.name.localeCompare(right.name) * sortDirection;
    }
    const leftValue = filters.sort === "students"
      ? left.registeredStudents
      : filters.sort === "capacity"
        ? left.studentCapacity
        : left.utilization;
    const rightValue = filters.sort === "students"
      ? right.registeredStudents
      : filters.sort === "capacity"
        ? right.studentCapacity
        : right.utilization;
    if (leftValue === null) return rightValue === null ? left.name.localeCompare(right.name) : 1;
    if (rightValue === null) return -1;
    return (leftValue - rightValue) * sortDirection || left.name.localeCompare(right.name);
  });
  const pageSize = 25;
  const tableTotal = filteredRows.length;
  const tablePages = Math.max(1, Math.ceil(tableTotal / pageSize));
  const tablePage = Math.min(filters.page, tablePages);
  const tableRows = filteredRows.slice((tablePage - 1) * pageSize, tablePage * pageSize);

  return {
    institutions: rows.map(({ id, name }) => ({ id, name })),
    academicYears,
    selectedAcademicYearId,
    totalInstitutions: rows.length,
    totalStudents: studentTotal,
    activeSubscriptions: activeSubscriptionCount,
    recordedUsageEvents: usageRecordCount,
    storageTotalMb: storageUsageRows.length > 0 ? storageTotalMb : null,
    storageMeasuredInstitutions: storageUsageRows.length,
    storageUnavailable,
    approachingCapacity,
    studentTrend,
    studentDistribution,
    subscriptionDistribution: subscriptionGroups,
    storageDistribution: storageInstitutions.slice(0, 10).map((institution) => ({
      label: institution.name,
      value: institution.storageConsumedMb ?? 0,
    })),
    usageTrend,
    hasStorageMeasurements: storageInstitutions.length > 0,
    hasUsageMeasurements: usageRecordCount > 0,
    hasStudentRegistrations: studentTrendRows.some((row) => row.value > BigInt(0)),
    rows: tableRows,
    tableTotal,
    tablePage,
    tablePageSize: pageSize,
    tablePages,
    tableSort: filters.sort,
    tableDirection: filters.direction,
    tableSearch: filters.search,
    dateRange: {
      from: dateRange.fromStr,
      to: dateRange.toStr,
      granularity: dateRange.granularity,
    },
  };
}
