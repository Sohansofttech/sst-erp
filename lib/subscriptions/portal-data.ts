import "server-only";

import { connection } from "next/server";
import { Prisma } from "@prisma/client";
import { getSession } from "@/lib/auth/session";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import { db } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { prisma as superAdminDb } from "@/lib/super-admin/prisma";
import {
  currentInstitutionSubscription,
  countManagedPlatformInstitutions,
  expiredSubscriptionWhere,
  isInstitutionAdminPortalRole,
  institutionPaymentWhere,
  institutionSubscriptionStatus,
  institutionSubscriptionWhere,
  managedPlatformInstitutionWhere,
} from "@/lib/subscriptions/portal-metrics";
import { normalizePlanDisplayName } from "@/lib/billing/plan-catalog";
import { getHistoricalInstitutionName } from "@/lib/billing/institution-snapshot";

export type SubscriptionPortalScope =
  | { role: "SUPER_ADMIN"; institutionId?: never }
  | { role: "INSTITUTION_ADMIN"; institutionId: string };

export type PortalInstitutionRecord = {
  id: string;
  recordSource: "PLATFORM" | "ERP_ONLY";
  billingLinked: boolean;
  reconciliationAvailable: boolean;
  /** Stored institution type (COLLEGE, SCHOOL, ACADEMY or legacy OTHER); used to offer only compatible plans. */
  institutionType: string;
  subscriptionId: string | null;
  institution: string;
  code: string;
  administrator: string;
  plan: string;
  pendingPlan: string | null;
  amount: number | null;
  currency: string | null;
  billingCycle: string | null;
  customCycleDays: number | null;
  storageLimitMb: number | null;
  studentLimit: number | null;
  studentLimitAvailable: boolean;
  students: number | null;
  remainingCapacity: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  subscriptionStatus: string;
  paymentStatus: string;
  archived: boolean;
};

export type PortalTransaction = {
  id: string;
  reference: string;
  institution: string;
  plan: string;
  amount: number;
  currency: string;
  date: string | null;
  provider: string;
  status: string;
  orderId: string | null;
  orderIdAvailable: boolean;
  paymentId: string | null;
};

export type PortalInstitutionListData = {
  records: PortalInstitutionRecord[];
  error: string | null;
  warnings: string[];
  subscriptionDataAvailable: boolean;
  studentCountsAvailable: boolean;
  paymentStatusAvailable: boolean;
  studentLimitAvailable: boolean;
};

export type PortalPaymentListData = {
  records: PortalTransaction[];
  error: string | null;
  orderIdAvailable: boolean;
};

export type PortalOverviewData = {
  institutionCount: number | null;
  activeSubscriptions: number | null;
  pendingSubscriptions: number | null;
  expiredSubscriptions: number | null;
  subscriptionGrowth: Array<{ label: string; value: number }>;
  upcomingRenewals: Array<{ institution: string; plan: string; date: string; status: string }>;
  expiringSubscriptions: Array<{ institution: string; plan: string; date: string; status: string }>;
  recentActivity: Array<{ id: string; institution: string; plan: string; status: string; date: string }>;
  recentTransactions: PortalTransaction[];
  institution: PortalInstitutionRecord | null;
  errors: string[];
};

export type PortalRevenueReportData = {
  from: string;
  to: string;
  successfulPayments: number | null;
  pendingPayments: number | null;
  failedPayments: number | null;
  undatedSuccessfulPayments: number | null;
  verifiedRevenueByCurrency: Array<{ currency: string; amount: number }>;
  monthlyRevenue: Array<{ month: string; label: string; currency: string; amount: number }>;
  paymentStatuses: Array<{ status: string; count: number }>;
  revenueByPlan: Array<{ plan: string; currency: string; amount: number; payments: number }>;
  revenueByInstitution: Array<{ institution: string; currency: string; amount: number; payments: number }>;
  available: boolean;
  error: string | null;
};

type SubscriptionRow = {
  id: string;
  institutionId: string | null;
  institutionSnapshot?: unknown;
  status: string;
  startsAt: Date;
  endsAt: Date | null;
  renewsAt: Date | null;
  createdAt: Date;
  plan: {
    name: string;
    price?: unknown;
    currency?: string;
    billingCycle?: string;
    customCycleDays?: number | null;
    storageLimitMb?: bigint | null;
    studentLimit?: number | null;
  };
  institution: { name: string } | null;
};

type PaymentRow = {
  id: string;
  invoiceId: string;
  amount: unknown;
  currency: string;
  status: string;
  provider: string | null;
  providerReference: string | null;
  providerOrderId?: string | null;
  paidAt: Date | null;
  createdAt: Date;
  invoice: {
    invoiceNumber: string;
    institutionId: string | null;
    subscriptionId: string | null;
    institutionSnapshot?: unknown;
    institution: { name: string } | null;
    subscription: { plan: { name: string } } | null;
  };
};

type DataResult<T> = { value: T | null; error: string | null };

function extractErrorDetails(error: unknown): { code: string; message: string; postgresCode?: string; details?: string; table?: string; column?: string } {
  if (!error || typeof error !== "object") {
    return { code: "unknown", message: typeof error === "string" ? error : "Unknown error" };
  }
  const errObj = error as {
    code?: unknown;
    message?: unknown;
    cause?: { code?: unknown; message?: unknown; driverAdapterError?: { cause?: { code?: unknown; message?: unknown } } };
    meta?: { code?: unknown; message?: unknown; details?: unknown; table?: unknown; column?: unknown; driverAdapterError?: { cause?: { code?: unknown; message?: unknown } } };
  };
  const codeValue =
    errObj.code ??
    errObj.cause?.code ??
    errObj.cause?.driverAdapterError?.cause?.code ??
    errObj.meta?.driverAdapterError?.cause?.code;
  const rawMessage =
    (typeof errObj.meta?.message === "string" && errObj.meta.message) ||
    (typeof errObj.cause?.message === "string" && errObj.cause.message) ||
    (typeof errObj.cause?.driverAdapterError?.cause?.message === "string" && errObj.cause.driverAdapterError.cause.message) ||
    (typeof errObj.message === "string" && errObj.message) ||
    "Unknown database error";
  const singleLineMessage = rawMessage.replace(/\s+/g, " ").trim().slice(0, 400);
  const postgresCode = errObj.meta?.code ?? errObj.cause?.code ?? errObj.cause?.driverAdapterError?.cause?.code ?? errObj.meta?.driverAdapterError?.cause?.code;
  const details = typeof errObj.meta?.details === "string" ? errObj.meta.details : undefined;
  return {
    code: codeValue !== undefined && codeValue !== null ? String(codeValue) : "unknown",
    message: singleLineMessage,
    postgresCode: postgresCode !== undefined && postgresCode !== null ? String(postgresCode) : undefined,
    details: details?.replace(/\s+/g, " ").trim().slice(0, 400),
    table: typeof errObj.meta?.table === "string" ? errObj.meta.table : undefined,
    column: typeof errObj.meta?.column === "string" ? errObj.meta.column : undefined,
  };
}

function logQueryFailure(source: string, error: unknown) {
  const detail = extractErrorDetails(error);
  console.error(`[SubscriptionCenter] ${source} query failed`, detail);
}

async function capture<T>(source: string, query: Promise<T>): Promise<DataResult<T>> {
  try {
    return { value: await query, error: null };
  } catch (error) {
    logQueryFailure(source, error);
    const { code } = extractErrorDetails(error);
    return { value: null, error: `${source} data could not be loaded (code: ${code}).` };
  }
}

function asDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function portalDb(scope: SubscriptionPortalScope) {
  return scope.role === "SUPER_ADMIN" ? superAdminDb : db;
}

async function getSchemaCapabilities(prisma: ReturnType<typeof portalDb>) {
  try {
    const columns: Array<{ table_name: string; column_name: string }> = await prisma.$queryRaw`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND (
          (table_name = 'SubscriptionPlan' AND column_name = 'studentLimit')
          OR (table_name = 'Payment' AND column_name = 'providerOrderId')
          OR (table_name = 'InstitutionSubscription' AND column_name = 'institutionSnapshot')
          OR (table_name = 'Invoice' AND column_name = 'institutionSnapshot')
        )
    `;
    const present = new Set(columns.map((column) => `${column.table_name}.${column.column_name}`));
    return {
      studentLimitAvailable: present.has("SubscriptionPlan.studentLimit"),
      orderIdAvailable: present.has("Payment.providerOrderId"),
      subscriptionSnapshotAvailable: present.has("InstitutionSubscription.institutionSnapshot"),
      invoiceSnapshotAvailable: present.has("Invoice.institutionSnapshot"),
    };
  } catch (error) {
    logQueryFailure("subscription schema capability", error);
    return {
      studentLimitAvailable: false,
      orderIdAvailable: false,
      subscriptionSnapshotAvailable: false,
      invoiceSnapshotAvailable: false,
    };
  }
}

export async function getSubscriptionPortalScope(): Promise<SubscriptionPortalScope> {
  await connection();
  const session = await getSession();
  if (isInstitutionAdminPortalRole(session?.role)) {
    const verifiedSession = await requireInstitutionAdminSession();
    return { role: "INSTITUTION_ADMIN", institutionId: verifiedSession.institutionId };
  }

  await requireSuperAdmin();
  return { role: "SUPER_ADMIN" };
}

function transactionFromRow(row: PaymentRow, orderIdAvailable: boolean): PortalTransaction {
  return {
    id: row.id,
    reference: row.id,
    institution: getHistoricalInstitutionName(row.invoice.institution, row.invoice.institutionSnapshot ?? null),
    plan: row.invoice.subscription?.plan.name ?? "Not linked",
    amount: Number(row.amount),
    currency: row.currency,
    date: asDate(row.paidAt),
    provider: row.provider ?? "Not specified",
    status: row.status,
    orderId: orderIdAvailable ? row.providerOrderId ?? null : null,
    orderIdAvailable,
    paymentId: row.providerReference,
  };
}

async function queryPayments(scope: SubscriptionPortalScope, take?: number) {
  const prisma = portalDb(scope);
  const capabilities = await getSchemaCapabilities(prisma);
  const select = {
    id: true,
    invoiceId: true,
    amount: true,
    currency: true,
    status: true,
    provider: true,
    providerReference: true,
    ...(capabilities.orderIdAvailable ? { providerOrderId: true } : {}),
    paidAt: true,
    createdAt: true,
    invoice: {
      select: {
        invoiceNumber: true,
        institutionId: true,
        subscriptionId: true,
        ...(capabilities.invoiceSnapshotAvailable ? { institutionSnapshot: true } : {}),
        institution: { select: { name: true } },
        subscription: { select: { plan: { select: { name: true } } } },
      },
    },
  };

  const result = await capture<PaymentRow[]>(
    "payment",
    prisma.payment.findMany({
      where: institutionPaymentWhere(scope),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(take === undefined ? {} : { take }),
      select,
    }) as Promise<PaymentRow[]>,
  );
  return { ...result, orderIdAvailable: capabilities.orderIdAvailable };
}

export async function getPortalPaymentList(scope: SubscriptionPortalScope): Promise<PortalPaymentListData> {
  const result = await queryPayments(scope);
  return {
    records: result.value?.map((row) => transactionFromRow(row, result.orderIdAvailable)) ?? [],
    error: result.error,
    orderIdAvailable: result.orderIdAvailable,
  };
}

export async function getPortalInstitutionList(scope: SubscriptionPortalScope): Promise<PortalInstitutionListData> {
  const prisma = portalDb(scope);
  const institutionId = scope.role === "INSTITUTION_ADMIN" ? scope.institutionId : undefined;
  await connection();
  const now = new Date();
  const capabilities = await getSchemaCapabilities(prisma);
  const subscriptionSelect = {
    id: true,
    institutionId: true,
    status: true,
    startsAt: true,
    endsAt: true,
    renewsAt: true,
    createdAt: true,
    ...(capabilities.subscriptionSnapshotAvailable ? { institutionSnapshot: true } : {}),
    plan: {
      select: capabilities.studentLimitAvailable
        ? { name: true, price: true, currency: true, billingCycle: true, customCycleDays: true, storageLimitMb: true, studentLimit: true }
        : { name: true, price: true, currency: true, billingCycle: true, customCycleDays: true, storageLimitMb: true },
    },
    institution: { select: { name: true } },
  };

  const institutionsResult = await capture<Array<{
    id: string;
    name: string;
    code: string | null;
    slug: string;
    type: string;
    status: string;
    archivedAt: Date | null;
    primaryAdminUserId: string | null;
  }>>(
    "institution",
    prisma.platformInstitution.findMany({
      where: institutionId ? { id: institutionId } : undefined,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        code: true,
        slug: true,
        type: true,
        status: true,
        archivedAt: true,
        primaryAdminUserId: true,
      },
    }),
  );
  const legacyInstitutionsResult = scope.role === "SUPER_ADMIN"
    ? await capture<Array<{ id: string; name: string; code: string | null; slug: string | null; type: string | null }>>(
        "unlinked ERP institution",
        prisma.$queryRaw`
          SELECT e.id::text AS id, e.name, e.code, e.slug, e.type::text AS type
          FROM institutions e
          WHERE NOT EXISTS (SELECT 1 FROM "Institution" p WHERE p.id::text = e.id::text)
          ORDER BY e.name
        `,
      )
    : { value: [] as Array<{ id: string; name: string; code: string | null; slug: string | null; type: string | null }>, error: null };
  const legacyIdentityResult = await capture<Array<{ id: string }>>(
    "ERP institution identity",
    institutionId
      ? prisma.$queryRaw`SELECT id::text AS id FROM institutions WHERE id = ${institutionId}::uuid`
      : prisma.$queryRaw`SELECT id::text AS id FROM institutions`,
  );
  const subscriptionsResult = await capture<SubscriptionRow[]>(
    "subscription",
    (async () => {
      const ids = await prisma.$queryRaw<Array<{ id: string }>>`
        WITH ranked AS (
          SELECT s.id, s.status,
            row_number() OVER (PARTITION BY s."institutionId" ORDER BY
              CASE WHEN s."startsAt" <= ${now} AND (s."endsAt" IS NULL OR s."endsAt" > ${now}) AND s.status IN ('ACTIVE', 'TRIALING') THEN 0
                   WHEN s."startsAt" <= ${now} AND (s."endsAt" IS NULL OR s."endsAt" > ${now}) AND s.status NOT IN ('EXPIRED', 'CANCELED') THEN 1 ELSE 2 END,
              s."startsAt" DESC, s."createdAt" DESC, s.id DESC) AS current_rank,
            row_number() OVER (PARTITION BY s."institutionId", s.status ORDER BY s."startsAt" DESC, s."createdAt" DESC, s.id DESC) AS status_rank
          FROM "InstitutionSubscription" s
          ${institutionId ? Prisma.sql`WHERE s."institutionId" = ${institutionId}::uuid` : Prisma.empty}
        )
        SELECT id FROM ranked WHERE current_rank = 1 OR (status = 'PAST_DUE' AND status_rank <= 2)
      `;
      return prisma.institutionSubscription.findMany({
        where: { id: { in: ids.map((item) => item.id) } },
        orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        select: subscriptionSelect,
      }) as Promise<SubscriptionRow[]>;
    })(),
  );
  const countsResult = await capture<Array<{ institutionId: string; count: number }>>(
    "student count",
    institutionId
      ? prisma.student.count({ where: { institutionId } }).then((count: number) => [{ institutionId, count }])
      : prisma.student.groupBy({
          by: ["institutionId"],
          _count: { _all: true },
        }).then((groups: Array<{ institutionId: string; _count: { _all: number } }>) =>
          groups.map((group) => ({ institutionId: group.institutionId, count: group._count._all })),
        ),
  );

  const institutions = institutionsResult.value ?? [];
  const legacyInstitutionIds = new Set((legacyIdentityResult.value ?? []).map((entry) => entry.id));
  const adminIds = institutions
    .map((institution: { primaryAdminUserId: string | null }) => institution.primaryAdminUserId)
    .filter((id: string | null): id is string => Boolean(id));
  const administratorsResult = adminIds.length
    ? await capture<Array<{ id: string; name: string }>>(
        "institution administrator",
        prisma.platformUser.findMany({
          where: { id: { in: adminIds } },
          select: { id: true, name: true },
        }),
      )
    : { value: [] as Array<{ id: string; name: string }>, error: null };
  const missingAdminInstitutionIds = institutions
    .filter((institution: { primaryAdminUserId: string | null }) => !institution.primaryAdminUserId)
    .map((institution: { id: string }) => institution.id);
  const membershipAdministratorsResult = missingAdminInstitutionIds.length
    ? await capture<Array<{ institutionId: string; user: { name: string } }>>(
        "institution administrator membership",
        prisma.institutionMembership.findMany({
          where: {
            institutionId: { in: missingAdminInstitutionIds },
            status: "ACTIVE",
            roles: {
              some: {
                role: { code: { in: ["INSTITUTION_ADMIN", "ADMIN"] } },
              },
            },
          },
          orderBy: { createdAt: "asc" },
          select: { institutionId: true, user: { select: { name: true } } },
        }),
      )
    : { value: [] as Array<{ institutionId: string; user: { name: string } }>, error: null };
  const administrators = new Map(
    (administratorsResult.value ?? []).map((user: { id: string; name: string }) => [user.id, user.name]),
  );
  const membershipAdministrators = new Map<string, string>();
  for (const membership of membershipAdministratorsResult.value ?? []) {
    if (!membershipAdministrators.has(membership.institutionId)) {
      membershipAdministrators.set(membership.institutionId, membership.user.name);
    }
  }
  const subscriptionsByInstitution = new Map<string, SubscriptionRow[]>();
  for (const subscription of subscriptionsResult.value ?? []) {
    if (!subscription.institutionId) continue;
    const entries = subscriptionsByInstitution.get(subscription.institutionId) ?? [];
    entries.push(subscription);
    subscriptionsByInstitution.set(subscription.institutionId, entries);
  }
  const selectedSubscriptions = institutions.map((institution) => ({
    institutionId: institution.id,
    subscriptionId: currentInstitutionSubscription(subscriptionsByInstitution.get(institution.id) ?? [], now)?.id ?? null,
  }));
  const paymentsResult = await capture<Array<{ institutionId: string; status: string; subscriptionId: string | null }>>(
    "institution payment status",
    selectedSubscriptions.length
      ? prisma.$queryRaw`
          WITH selected("institutionId", "subscriptionId") AS (VALUES ${Prisma.join(selectedSubscriptions.map((item) =>
            Prisma.sql`(${item.institutionId}::uuid, ${item.subscriptionId}::uuid)`))})
          SELECT s."institutionId"::text AS "institutionId", p.status::text AS status, s."subscriptionId"::text AS "subscriptionId"
          FROM selected s
          JOIN LATERAL (
            SELECT pay.status FROM "Payment" pay JOIN "Invoice" i ON i.id = pay."invoiceId"
            WHERE i."institutionId" = s."institutionId"
              AND (s."subscriptionId" IS NULL OR i."subscriptionId" = s."subscriptionId")
            ORDER BY pay."createdAt" DESC, pay.id DESC LIMIT 1
          ) p ON true
        `
      : Promise.resolve([]),
  );
  const studentCounts = new Map(
    (countsResult.value ?? []).map((entry: { institutionId: string; count: number }) => [entry.institutionId, entry.count]),
  );
  const paymentsByInstitution = new Map<string, Array<{ status: string; subscriptionId: string | null }>>();
  for (const payment of paymentsResult.value ?? []) {
    const entries = paymentsByInstitution.get(payment.institutionId) ?? [];
    entries.push({ status: payment.status, subscriptionId: payment.subscriptionId });
    paymentsByInstitution.set(payment.institutionId, entries);
  }

  const records = institutions.map((institution: {
    id: string;
    name: string;
    code: string | null;
    slug: string;
    type: string;
    status: string;
    archivedAt: Date | null;
    primaryAdminUserId: string | null;
  }): PortalInstitutionRecord => {
    const history = subscriptionsByInstitution.get(institution.id) ?? [];
    const subscription = currentInstitutionSubscription(history, now);
    const paymentHistory = paymentsByInstitution.get(institution.id) ?? [];
    const relevantPayments = subscription
      ? paymentHistory.filter((payment) => payment.subscriptionId === subscription.id)
      : paymentHistory;
    const latestPayment = relevantPayments[0];
    const registeredStudents = countsResult.error ? null : studentCounts.get(institution.id) ?? 0;
    const studentLimit = subscription && capabilities.studentLimitAvailable
      ? subscription.plan.studentLimit ?? null
      : null;
    const status = institutionSubscriptionStatus(subscription, now);

    return {
      id: institution.id,
      recordSource: "PLATFORM",
      billingLinked: legacyInstitutionIds.has(institution.id),
      reconciliationAvailable: false,
      institutionType: institution.type,
      subscriptionId: subscription?.id ?? null,
      institution: institution.name,
      code: institution.code ?? institution.slug,
      administrator: institution.primaryAdminUserId
        ? administrators.get(institution.primaryAdminUserId) ?? membershipAdministrators.get(institution.id) ?? "Unavailable"
        : membershipAdministrators.get(institution.id) ?? "Not assigned",
      plan: subscriptionsResult.error
        ? "Unavailable"
        : subscription?.plan.name
          ? normalizePlanDisplayName(subscription.plan.name)
          : "No subscription assigned",
      pendingPlan: (() => {
        const pending = history.find((item) => item.status === "PAST_DUE" && item.id !== subscription?.id);
        return pending ? normalizePlanDisplayName(pending.plan.name) : null;
      })(),
      amount: subscription?.plan.price != null ? Number(subscription.plan.price) : null,
      currency: subscription?.plan.currency ?? null,
      billingCycle: subscription?.plan.billingCycle ?? null,
      customCycleDays: subscription?.plan.customCycleDays ?? null,
      storageLimitMb: subscription?.plan.storageLimitMb != null ? Number(subscription.plan.storageLimitMb) : null,
      studentLimit,
      studentLimitAvailable: capabilities.studentLimitAvailable,
      students: registeredStudents,
      remainingCapacity: studentLimit === null || registeredStudents === null
        ? null
        : Math.max(0, studentLimit - registeredStudents),
      startsAt: subscription ? asDate(subscription.startsAt) : null,
      expiresAt: subscription ? asDate(subscription.endsAt) : null,
      subscriptionStatus: subscriptionsResult.error ? "UNAVAILABLE" : status,
      paymentStatus: paymentsResult.error
        ? "UNAVAILABLE"
        : latestPayment?.status ?? "NO_PAYMENT_RECORD",
      archived: Boolean(institution.archivedAt) || institution.status === "ARCHIVED",
    };
  });
  records.push(...(legacyInstitutionsResult.value ?? []).map((institution): PortalInstitutionRecord => ({
    id: institution.id,
    recordSource: "ERP_ONLY",
    billingLinked: false,
    reconciliationAvailable: true,
    institutionType: institution.type ?? "COLLEGE",
    subscriptionId: null,
    institution: institution.name,
    code: institution.code ?? institution.slug ?? institution.id,
    administrator: "Not linked to platform",
    plan: "Not linked to billing",
    pendingPlan: null,
    amount: null,
    currency: null,
    billingCycle: null,
    customCycleDays: null,
    storageLimitMb: null,
    studentLimit: null,
    studentLimitAvailable: capabilities.studentLimitAvailable,
    students: countsResult.error ? null : studentCounts.get(institution.id) ?? 0,
    remainingCapacity: null,
    startsAt: null,
    expiresAt: null,
    subscriptionStatus: "NOT_LINKED",
    paymentStatus: "NOT_LINKED",
    archived: false,
  })));

  const errors = [
    institutionsResult.error,
    legacyInstitutionsResult.error,
    legacyIdentityResult.error,
    subscriptionsResult.error,
    countsResult.error,
    paymentsResult.error,
    administratorsResult.error,
    membershipAdministratorsResult.error,
  ].filter((error): error is string => Boolean(error));

  return {
    records,
    error: institutionsResult.error ?? legacyInstitutionsResult.error,
    warnings: errors,
    subscriptionDataAvailable: !subscriptionsResult.error,
    studentCountsAvailable: !countsResult.error,
    paymentStatusAvailable: !paymentsResult.error,
    studentLimitAvailable: capabilities.studentLimitAvailable,
  };
}

export async function getPortalOverview(scope: SubscriptionPortalScope): Promise<PortalOverviewData> {
  const prisma = portalDb(scope);
  const institutionId = scope.role === "INSTITUTION_ADMIN" ? scope.institutionId : undefined;
  await connection();
  const now = new Date();
  const renewalEnd = new Date(now);
  renewalEnd.setDate(renewalEnd.getDate() + 30);
  const capabilities = await getSchemaCapabilities(prisma);
  const subscriptionScope = institutionSubscriptionWhere(scope);
  const operationalSubscriptionScope: Prisma.InstitutionSubscriptionWhereInput | undefined =
    scope.role === "SUPER_ADMIN"
      ? { institution: managedPlatformInstitutionWhere }
      : subscriptionScope;
  const current = { status: { in: ["ACTIVE", "TRIALING"] }, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } satisfies Prisma.InstitutionSubscriptionWhereInput;
  const months = Array.from({ length: 6 }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - 4 + index, 1);
    return { start, end, label: start.toLocaleDateString("en-IN", { month: "short" }) };
  });
  const select = {
    id: true, institutionId: true, status: true, startsAt: true, endsAt: true, renewsAt: true, createdAt: true,
    ...(capabilities.subscriptionSnapshotAvailable ? { institutionSnapshot: true } : {}),
    institution: { select: { name: true } }, plan: { select: { name: true } },
  };
  const institutionData = institutionId ? await getPortalInstitutionList(scope) : null;
  const institutionCount = await capture("institution overview", scope.role === "SUPER_ADMIN"
    ? countManagedPlatformInstitutions(prisma.platformInstitution)
    : prisma.platformInstitution.count({ where: { id: institutionId } }));
  const recentPayments = await (scope.role === "INSTITUTION_ADMIN"
    ? queryPayments(scope, 5)
    : Promise.resolve({ value: [] as PaymentRow[], error: null, orderIdAvailable: false }));
  const subscriptionStats = await capture("subscription overview", (async () => {
    const activeCount = await prisma.institutionSubscription.count({ where: { ...operationalSubscriptionScope, ...current } });
    const pastDueCount = await prisma.institutionSubscription.count({ where: { ...operationalSubscriptionScope, status: "PAST_DUE" } });
    const expiredCount = await prisma.institutionSubscription.count({ where: { ...operationalSubscriptionScope, ...expiredSubscriptionWhere(now) } });
    const monthlyCounts: number[] = [];
    for (const { start, end } of months) {
      monthlyCounts.push(await prisma.institutionSubscription.count({ where: { ...subscriptionScope, createdAt: { gte: start, lt: end } } }));
    }
    const renewalRows = await prisma.institutionSubscription.findMany({ where: { ...operationalSubscriptionScope, ...current, OR: [
      { renewsAt: { gte: now, lte: renewalEnd } },
      { renewsAt: null, endsAt: { gte: now, lte: renewalEnd, gt: now } },
    ], AND: [{ OR: current.OR }] }, select });
    const expiringRows = await prisma.institutionSubscription.findMany({ where: { ...operationalSubscriptionScope, ...current, endsAt: { gt: now, lte: renewalEnd } }, orderBy: { endsAt: "asc" }, select });
    const recentRows = await prisma.institutionSubscription.findMany({ where: subscriptionScope, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 5, select });
    return [activeCount, pastDueCount, expiredCount, monthlyCounts, renewalRows, expiringRows, recentRows] as const;
  })());
  const stats = subscriptionStats.value;
  const upcoming = (stats?.[4] ?? []).sort((a, b) => ((a.renewsAt ?? a.endsAt)?.getTime() ?? 0) - ((b.renewsAt ?? b.endsAt)?.getTime() ?? 0));
  const transactionAvailable = !recentPayments.error;
  return {
    institutionCount: institutionCount.value,
    activeSubscriptions: stats?.[0] ?? null,
    pendingSubscriptions: stats?.[1] ?? null,
    expiredSubscriptions: stats?.[2] ?? null,
    subscriptionGrowth: stats ? months.map(({ label }, index) => ({ label, value: stats[3][index] })) : [],
    upcomingRenewals: upcoming.map((item) => ({ institution: getHistoricalInstitutionName(item.institution, "institutionSnapshot" in item ? item.institutionSnapshot : null), plan: item.plan.name, date: asDate(item.renewsAt ?? item.endsAt) ?? "Unavailable", status: item.status })),
    expiringSubscriptions: (stats?.[5] ?? []).map((item) => ({ institution: getHistoricalInstitutionName(item.institution, "institutionSnapshot" in item ? item.institutionSnapshot : null), plan: item.plan.name, date: asDate(item.endsAt) ?? "Unavailable", status: item.status })),
    recentActivity: (stats?.[6] ?? []).map((item) => ({ id: item.id, institution: getHistoricalInstitutionName(item.institution, "institutionSnapshot" in item ? item.institutionSnapshot : null), plan: item.plan.name, status: item.status, date: asDate(item.createdAt) ?? "Unavailable" })),
    recentTransactions: transactionAvailable ? (recentPayments.value ?? []).map((row) => transactionFromRow(row, recentPayments.orderIdAvailable)) : [],
    institution: institutionData?.records[0] ?? null,
    errors: [institutionCount.error, ...(institutionData?.warnings ?? []), subscriptionStats.error, recentPayments.error].filter((error): error is string => Boolean(error)),
  };
}

function validReportDate(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

/** Financial report aggregates come from persisted Payment rows only. */
export async function getPortalRevenueReport(
  scope: SubscriptionPortalScope,
  requestedFrom?: string,
  requestedTo?: string,
): Promise<PortalRevenueReportData> {
  const now = new Date();
  const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const fromDate = validReportDate(requestedFrom) ?? defaultFrom;
  const parsedTo = validReportDate(requestedTo) ?? defaultTo;
  const toDate = new Date(parsedTo.getTime() + 24 * 60 * 60 * 1000);
  const from = fromDate.toISOString().slice(0, 10);
  const to = new Date(toDate.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (fromDate >= toDate) {
    return {
      from, to, successfulPayments: 0, pendingPayments: 0, failedPayments: 0,
      undatedSuccessfulPayments: null, verifiedRevenueByCurrency: [], monthlyRevenue: [],
      paymentStatuses: [], revenueByPlan: [], revenueByInstitution: [], available: false,
      error: "Start date must be before the end date.",
    };
  }

  const prisma = portalDb(scope);
  const paymentScope = institutionPaymentWhere(scope);
  const startedAt = fromDate;
  const endedAt = toDate;
  const results = await capture("revenue report", Promise.all([
    prisma.payment.groupBy({
      by: ["status"],
      where: {
        ...paymentScope,
        status: { in: ["PENDING", "FAILED", "REFUNDED"] },
        createdAt: { gte: startedAt, lt: endedAt },
      },
      _count: { _all: true },
    }),
    prisma.payment.count({
      where: { ...paymentScope, status: "SUCCEEDED", paidAt: { gte: startedAt, lt: endedAt } },
    }),
    prisma.payment.count({ where: { ...paymentScope, status: "SUCCEEDED", paidAt: null } }),
    prisma.$queryRaw<Array<{ currency: string; amount: unknown }>>`
      SELECT p.currency, SUM(p.amount) AS amount
      FROM "Payment" p
      WHERE p.status = 'SUCCEEDED' AND p."paidAt" >= ${startedAt} AND p."paidAt" < ${endedAt}
        ${scope.role === "INSTITUTION_ADMIN" ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Invoice" i WHERE i.id = p."invoiceId" AND i."institutionId" = ${scope.institutionId}::uuid)` : Prisma.empty}
      GROUP BY p.currency ORDER BY p.currency
    `,
    prisma.$queryRaw<Array<{ month: string; currency: string; amount: unknown }>>`
      SELECT to_char(date_trunc('month', p."paidAt"), 'YYYY-MM') AS month, p.currency, SUM(p.amount) AS amount
      FROM "Payment" p
      WHERE p.status = 'SUCCEEDED' AND p."paidAt" >= ${startedAt} AND p."paidAt" < ${endedAt}
        ${scope.role === "INSTITUTION_ADMIN" ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Invoice" i WHERE i.id = p."invoiceId" AND i."institutionId" = ${scope.institutionId}::uuid)` : Prisma.empty}
      GROUP BY date_trunc('month', p."paidAt"), p.currency ORDER BY month, p.currency
    `,
    prisma.$queryRaw<Array<{ plan: string; currency: string; amount: unknown; payments: bigint | number }>>`
      SELECT COALESCE(sp.name, 'Not linked') AS plan, p.currency, SUM(p.amount) AS amount, COUNT(*) AS payments
      FROM "Payment" p
      JOIN "Invoice" i ON i.id = p."invoiceId"
      LEFT JOIN "InstitutionSubscription" s ON s.id = i."subscriptionId"
      LEFT JOIN "SubscriptionPlan" sp ON sp.id = s."planId"
      WHERE p.status = 'SUCCEEDED' AND p."paidAt" >= ${startedAt} AND p."paidAt" < ${endedAt}
        ${scope.role === "INSTITUTION_ADMIN" ? Prisma.sql`AND i."institutionId" = ${scope.institutionId}::uuid` : Prisma.empty}
      GROUP BY COALESCE(sp.name, 'Not linked'), p.currency ORDER BY SUM(p.amount) DESC
    `,
    prisma.$queryRaw<Array<{ institution: string; currency: string; amount: unknown; payments: bigint | number }>>`
      SELECT COALESCE(i2.name, 'Institution unavailable') AS institution, p.currency, SUM(p.amount) AS amount, COUNT(*) AS payments
      FROM "Payment" p
      JOIN "Invoice" i ON i.id = p."invoiceId"
      LEFT JOIN "Institution" i2 ON i2.id = i."institutionId"
      WHERE p.status = 'SUCCEEDED' AND p."paidAt" >= ${startedAt} AND p."paidAt" < ${endedAt}
        ${scope.role === "INSTITUTION_ADMIN" ? Prisma.sql`AND i."institutionId" = ${scope.institutionId}::uuid` : Prisma.empty}
      GROUP BY COALESCE(i2.name, 'Institution unavailable'), p.currency ORDER BY SUM(p.amount) DESC
    `,
  ]));

  if (!results.value) {
    return {
      from, to, successfulPayments: null, pendingPayments: null, failedPayments: null,
      undatedSuccessfulPayments: null, verifiedRevenueByCurrency: [], monthlyRevenue: [],
      paymentStatuses: [], revenueByPlan: [], revenueByInstitution: [], available: false,
      error: results.error,
    };
  }
  const [statuses, successfulPayments, undatedSuccessfulPayments, revenue, monthly, byPlan, byInstitution] = results.value;
  const statusCounts = new Map(statuses.map((row) => [String(row.status), row._count._all]));
  statusCounts.set("SUCCEEDED", successfulPayments);
  const monthlyRows = monthly as Array<{ month: string; currency: string; amount: unknown }>;
  const monthLabels = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
  return {
    from,
    to,
    successfulPayments,
    pendingPayments: statusCounts.get("PENDING") ?? 0,
    failedPayments: statusCounts.get("FAILED") ?? 0,
    undatedSuccessfulPayments,
    verifiedRevenueByCurrency: (revenue as Array<{ currency: string; amount: unknown }>).map((row) => ({ currency: row.currency, amount: Number(row.amount ?? 0) })),
    monthlyRevenue: monthlyRows.map((row) => ({
      month: row.month,
      label: monthLabels.format(new Date(`${row.month}-01T00:00:00.000Z`)),
      currency: row.currency,
      amount: Number(row.amount ?? 0),
    })),
    paymentStatuses: Array.from(statusCounts, ([status, count]) => ({ status, count })).sort((a, b) => a.status.localeCompare(b.status)),
    revenueByPlan: (byPlan as Array<{ plan: string; currency: string; amount: unknown; payments: bigint | number }>).map((row) => ({ plan: row.plan, currency: row.currency, amount: Number(row.amount ?? 0), payments: Number(row.payments) })),
    revenueByInstitution: (byInstitution as Array<{ institution: string; currency: string; amount: unknown; payments: bigint | number }>).map((row) => ({ institution: row.institution, currency: row.currency, amount: Number(row.amount ?? 0), payments: Number(row.payments) })),
    available: true,
    error: null,
  };
}
