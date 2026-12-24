import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/super-admin/prisma";
import { randomUUID } from "node:crypto";
import {
  measureSuperAdminDb,
  measureSuperAdminTask,
  withSuperAdminDbOperationTimings,
} from "@/lib/super-admin/performance";
import {
  buildSubscriptionDistribution,
  buildSubscriptionPlanMetrics,
} from "@/lib/super-admin/subscription-distribution";
import { expiredSubscriptionWhere, managedPlatformInstitutionWhere } from "@/lib/subscriptions/portal-metrics";
import { INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES } from "@/lib/subscriptions/plan-availability";
import {
  buildTimelineBuckets,
  resolveDashboardDateRange,
  toUtcDateString,
  type DashboardPresetRange,
  type TimelineGranularity,
} from "@/lib/super-admin/date-range";

type TimelinePoint = {
  label: string;
  institutions: number;
  students: number;
  users: number;
  subscriptions: number;
  revenue: number;
};

export async function getDashboardSummary(filter?: {
  from?: Date;
  until?: Date;
  range?: DashboardPresetRange;
  fromStr?: string;
  toStr?: string;
  correlationId?: string;
}) {
  const correlationId = filter?.correlationId ?? randomUUID();
  const measuredPrisma = withSuperAdminDbOperationTimings(prisma, correlationId, "dashboard");
  const now = new Date();
  const resolvedDefault = resolveDashboardDateRange({ range: filter?.range ?? "12m", now });
  const defaultFrom = resolvedDefault.valid ? resolvedDefault.from : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const defaultUntil = resolvedDefault.valid ? resolvedDefault.until : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

  const from = filter?.from ?? defaultFrom;
  const until = filter?.until ?? defaultUntil;
  const fromStr = filter?.fromStr ?? toUtcDateString(from);
  const toStr = filter?.toStr ?? toUtcDateString(new Date(until.getTime() - 1));
  const range: DashboardPresetRange = filter?.range ?? (resolvedDefault.valid ? resolvedDefault.range : "12m");

  const activityPeriod = { createdAt: { gte: from, lt: until } };
  const paidPeriod = { paidAt: { gte: from, lt: until } };
  const activeSubscriptionWhere = { institutionId: { not: null }, status: "ACTIVE" as const, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
  const { granularity, buckets } = buildTimelineBuckets(from, until);
  const points: TimelinePoint[] = [];
  for (let i = 0; i < buckets.length && (granularity !== "month" || points.length < 24); i++) {
    points.push({
      label: buckets[i].label,
      institutions: 0,
      students: 0,
      users: 0,
      subscriptions: 0,
      revenue: 0,
    });
  }
  const timeline = points;
  const activeBuckets = buckets.slice(0, timeline.length);

  const boundaries = activeBuckets.map((bucket) =>
    Prisma.sql`(${bucket.idx}, ${bucket.start}::timestamptz, ${bucket.end}::timestamptz)`
  );

  const [
    totalStudents,
    expiredSubscriptions,
    recentInstitutions,
    recentAuditLogs,
    recentNotifications,
    expiringSubscriptions,
    failedPayments,
    openSupportTickets,
    storageMetric,
    timelineTotals,
    revenueTotals,
    subscriptionPlanMetrics,
    subscriptionStatusDistribution,
    paymentStatusDistribution,
    institutionStatusDistribution,
    onboardingFunnel,
    institutionPerformance,
    studentPopulation,
    usageByInstitution,
    moduleUsage,
    roleDistribution,
    periodInstitutions,
    periodStudents,
    periodUsers,
    periodSubscriptions,
    periodFailedPayments,
  ] = await measureSuperAdminTask(correlationId, "dashboard.summary.query_fanout", () => Promise.all([
    measuredPrisma.student.count(),
    measuredPrisma.institutionSubscription.count({ where: { ...expiredSubscriptionWhere(now), institutionId: { not: null } } }),
    measuredPrisma.platformInstitution.findMany({
      where: activityPeriod,
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, name: true, type: true, status: true, createdAt: true },
    }),
    measuredPrisma.platformAuditLog.findMany({
      where: activityPeriod,
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { user: { select: { name: true, email: true } }, institution: { select: { name: true } } },
    }),
    measuredPrisma.platformNotification.findMany({ where: { status: { in: ["PUBLISHED", "SCHEDULED"] } }, orderBy: { createdAt: "desc" }, take: 4, select: { id: true, title: true, status: true, createdAt: true } }),
    measuredPrisma.institutionSubscription.findMany({
      where: { ...activeSubscriptionWhere, endsAt: { gte: now, lte: new Date(now.getTime() + 30 * 86400000) } },
      orderBy: { endsAt: "asc" },
      take: 5,
      select: { id: true, endsAt: true, institution: { select: { name: true } } },
    }),
    measuredPrisma.payment.count({ where: { status: "FAILED" } }),
    measuredPrisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS", "WAITING_FOR_RESPONSE"] } } }),
    measuredPrisma.institutionUsageMetric.findMany({
      where: { metric: "storage_bytes" },
      distinct: ["institutionId"],
      orderBy: { measuredAt: "desc" },
      select: { value: true },
    }),
    measureSuperAdminDb(correlationId, "dashboard.timeline.aggregate", () => measuredPrisma.$queryRaw<Array<{ idx: number; institutions: bigint; students: bigint; users: bigint; subscriptions: bigint; revenue: Prisma.Decimal }>>`
      WITH periods(idx, start_at, end_at) AS (VALUES ${Prisma.join(boundaries)})
      SELECT p.idx,
        (SELECT count(*) FROM "Institution" x WHERE x."createdAt" >= p.start_at AND x."createdAt" < p.end_at) AS institutions,
        (SELECT count(*) FROM "Student" x WHERE x."createdAt" >= p.start_at AND x."createdAt" < p.end_at) AS students,
        (SELECT count(*) FROM "User" x WHERE x."createdAt" >= p.start_at AND x."createdAt" < p.end_at) AS users,
        (SELECT count(*) FROM "InstitutionSubscription" x WHERE x."createdAt" >= p.start_at AND x."createdAt" < p.end_at) AS subscriptions,
        (SELECT COALESCE(sum(x.amount), 0) FROM "Payment" x WHERE x.status = 'SUCCEEDED' AND x."paidAt" >= p.start_at AND x."paidAt" < p.end_at) AS revenue
      FROM periods p
    `),
    measureSuperAdminDb(correlationId, "dashboard.revenue.aggregate", () => measuredPrisma.$queryRaw<Array<{ label: string; currency: string; value: Prisma.Decimal }>>`
      SELECT revenue.label, revenue.currency, sum(revenue.amount) AS value
      FROM (
        SELECT CASE WHEN p.code IN (${Prisma.join(INTERNAL_TEST_SUBSCRIPTION_PLAN_CODES)})
          THEN 'Historical / internal plan' ELSE COALESCE(p.name, 'Unassigned') END AS label,
          pay.currency, pay.amount
        FROM "Payment" pay
        JOIN "Invoice" i ON i.id = pay."invoiceId"
        LEFT JOIN "InstitutionSubscription" s ON s.id = i."subscriptionId"
        LEFT JOIN "SubscriptionPlan" p ON p.id = s."planId"
        WHERE pay.status = 'SUCCEEDED' AND pay."paidAt" >= ${from} AND pay."paidAt" < ${until}
      ) revenue
      GROUP BY revenue.label, revenue.currency
    `),
    measuredPrisma.institutionSubscription.groupBy({ by: ["planId"], where: activeSubscriptionWhere, _count: { _all: true } }).then(async (distribution) => {
      const plans = await measuredPrisma.subscriptionPlan.findMany({
        where: {
          OR: [
            { archivedAt: null },
            { id: { in: distribution.map((item) => item.planId) } },
          ],
        },
        select: { id: true, code: true, name: true, price: true, currency: true, billingCycle: true, customCycleDays: true },
      });
      return buildSubscriptionPlanMetrics(plans, distribution);
    }),
    measuredPrisma.institutionSubscription.groupBy({ by: ["status"], where: { institutionId: { not: null } }, _count: { _all: true } }).then((items) => items.map((item) => ({ label: item.status, value: item._count._all }))),
    measuredPrisma.payment.groupBy({ by: ["status"], where: activityPeriod, _count: { _all: true } }).then((items) => items.map((item) => ({ label: item.status, value: item._count._all }))),
    measuredPrisma.platformInstitution.groupBy({ by: ["status"], where: managedPlatformInstitutionWhere, _count: { _all: true } }).then((items) => items.map((item) => ({ label: item.status, value: item._count._all }))),
    measuredPrisma.platformInstitution.groupBy({ by: ["onboardingStage"], _count: { _all: true } }).then((items) => items.map((item) => ({ label: item.onboardingStage, value: item._count._all }))),
    measuredPrisma.platformInstitution.findMany({
      where: { archivedAt: null },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        name: true,
        status: true,
        _count: { select: { memberships: { where: { status: "ACTIVE" } } } },
        subscriptions: { where: activeSubscriptionWhere, orderBy: { startsAt: "desc" }, take: 1, select: { plan: { select: { code: true, name: true } } } },
      },
    }).then((institutions) => institutions.map((institution) => {
      const rawPlan = institution.subscriptions[0]?.plan;
      const planName = rawPlan ? (rawPlan.code === "FREE_TRIAL" || rawPlan.name === "Free Trial" ? "Trial" : rawPlan.name) : null;
      return { id: institution.id, name: institution.name, status: institution.status, activeUsers: institution._count.memberships, plan: planName };
    })),
    measuredPrisma.institution.findMany({ orderBy: { students: { _count: "desc" } }, take: 5, select: { id: true, name: true, _count: { select: { students: true } } } }).then((institutions) => institutions.map((institution) => ({ id: institution.id, name: institution.name, students: institution._count.students }))),
    measuredPrisma.institutionUsageMetric.findMany({ orderBy: { measuredAt: "desc" }, take: 100, select: { institutionId: true, metric: true, value: true, unit: true, institution: { select: { name: true } } } }),
    measuredPrisma.institutionFeatureOverride.groupBy({ by: ["featureId"], where: { enabled: true }, _count: { _all: true } }).then(async (items) => {
      const features = await measuredPrisma.platformFeature.findMany({ where: { id: { in: items.map((item) => item.featureId) } }, select: { id: true, name: true } });
      const names = new Map(features.map((feature) => [feature.id, feature.name]));
      return items.map((item) => ({ label: names.get(item.featureId) ?? "Unknown feature", value: item._count._all }));
    }),
    measuredPrisma.platformUser.groupBy({ by: ["platformRole"], _count: { _all: true } }).then((items) => items.map((item) => ({ label: item.platformRole, value: item._count._all }))),
    measuredPrisma.platformInstitution.count({ where: { ...managedPlatformInstitutionWhere, ...activityPeriod } }),
    measuredPrisma.student.count({ where: activityPeriod }),
    measuredPrisma.platformUser.count({ where: activityPeriod }),
    measuredPrisma.institutionSubscription.count({ where: activityPeriod }),
    measuredPrisma.payment.count({ where: { status: "FAILED", ...activityPeriod } }),
    void paidPeriod,
  ]));
  const totalUsers = roleDistribution.reduce((total, item) => total + item.value, 0);
  const activeSubscriptions = subscriptionPlanMetrics.reduce((total, item) => total + item.value, 0);

  let totalInstitutions = 0;
  let activeInstitutions = 0;
  let suspendedInstitutions = 0;
  let pendingInstitutions = 0;
  for (const item of institutionStatusDistribution) {
    totalInstitutions += item.value;
    if (item.label === "ACTIVE") activeInstitutions = item.value;
    else if (item.label === "SUSPENDED") suspendedInstitutions = item.value;
    else if (item.label === "PENDING") pendingInstitutions = item.value;
  }

  for (const row of timelineTotals) {
    if (timeline[row.idx]) {
      Object.assign(timeline[row.idx], {
        institutions: Number(row.institutions),
        students: Number(row.students),
        users: Number(row.users),
        subscriptions: Number(row.subscriptions),
        revenue: Number(row.revenue),
      });
    }
  }
  const paymentCurrencies = new Set(revenueTotals.map((payment) => payment.currency));
  const revenueByPlan = revenueTotals.map(({ label, currency, value }) => ({
    label: label === "Free Trial" ? "Trial" : label,
    currency,
    value: Number(value),
  }));
  const periodRevenueTotal = paymentCurrencies.size === 1
    ? revenueByPlan.reduce((sum, item) => sum + item.value, 0)
    : paymentCurrencies.size === 0 ? 0 : null;

  const totalsByCurrency = new Map<string, number>();
  for (const { value, plan } of subscriptionPlanMetrics) {
    if (plan && value > 0) {
      const price = Number(plan.price);
      const monthly = plan.billingCycle === "MONTHLY" ? price : plan.billingCycle === "QUARTERLY" ? price / 3 : plan.billingCycle === "YEARLY" ? price / 12 : plan.customCycleDays ? price * 30 / plan.customCycleDays : null;
      if (monthly !== null) totalsByCurrency.set(plan.currency, (totalsByCurrency.get(plan.currency) ?? 0) + monthly * value);
    }
  }
  const subscriptionDistribution = buildSubscriptionDistribution(subscriptionPlanMetrics);

  const monthlyRecurringRevenue = totalsByCurrency.size === 1
    ? { currency: [...totalsByCurrency.keys()][0], amount: [...totalsByCurrency.values()][0] }
    : totalsByCurrency.size === 0 ? { currency: "INR", amount: 0 } : null;
  const latestUsage = new Map<string, { name: string; metric: string; value: number; unit: string }>();
  for (const metric of usageByInstitution) if (!latestUsage.has(`${metric.institutionId}:${metric.metric}`)) latestUsage.set(`${metric.institutionId}:${metric.metric}`, { name: metric.institution.name, metric: metric.metric, value: Number(metric.value), unit: metric.unit });

  const paidPaymentsInPeriod = paymentStatusDistribution.find((item) => item.label === "SUCCEEDED")?.value ?? 0;

  return {
    totalInstitutions,
    activeInstitutions,
    suspendedInstitutions,
    pendingInstitutions,
    totalStudents,
    totalUsers,
    activeSubscriptions,
    expiredSubscriptions,
    monthlyRecurringRevenue,
    recentInstitutions,
    recentAuditLogs,
    recentNotifications,
    expiringSubscriptions,
    failedPayments,
    openSupportTickets,
    storageBytes: storageMetric.length === 0 ? null : storageMetric.reduce((total, metric) => total + Number(metric.value), 0),
    timeline,
    subscriptionDistribution,
    subscriptionStatusDistribution,
    paymentStatusDistribution,
    institutionStatusDistribution,
    onboardingFunnel,
    institutionPerformance,
    studentPopulation,
    usageByInstitution: [...latestUsage.values()].slice(0, 8),
    moduleUsage,
    roleDistribution,
    revenueByPlan,
    revenueCurrency: paymentCurrencies.size === 1 ? [...paymentCurrencies][0] : null,
    appliedRange: {
      range,
      fromStr,
      toStr,
      granularity: granularity as TimelineGranularity,
    },
    periodStats: {
      institutions: periodInstitutions,
      students: periodStudents,
      users: periodUsers,
      subscriptions: periodSubscriptions,
      paidPayments: paidPaymentsInPeriod,
      failedPayments: periodFailedPayments,
      revenueTotal: periodRevenueTotal,
      revenueCurrency: paymentCurrencies.size === 1 ? [...paymentCurrencies][0] : (paymentCurrencies.size === 0 ? "INR" : null),
    },
  };
}

export type DashboardSummary = Awaited<ReturnType<typeof getDashboardSummary>>;
