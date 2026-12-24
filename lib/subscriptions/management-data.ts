import "server-only";
import { prisma } from "@/lib/super-admin/prisma";
import type { PlanCatalogue } from "./management-types";
import { isInternalTestSubscriptionPlan } from "./plan-availability";
import {
  DEFAULT_RENEWAL_CONFIG,
  DEFAULT_TRIAL_DURATION_DAYS,
  inferPlanCategory,
  isTrialPlanCode,
  isTrialPlanName,
  normalizePlanDisplayName,
  type PlanExtendedConfig,
} from "@/lib/billing/plan-catalog";
import { getHistoricalInstitutionName } from "@/lib/billing/institution-snapshot";

const COLUMN_CHECK_TTL_MS = 60_000;
const PLAN_CATALOGUE_TTL_MS = 30_000;
export const PLAN_EXTENDED_CONFIG_SETTING_KEY = "subscription.plan_configs";

let studentLimitColCache: { value: boolean; timestamp: number } | null = null;
let invoiceSnapshotColCache: { value: boolean; timestamp: number } | null = null;
let planCatalogueCache: { data: PlanCatalogue; timestamp: number } | null = null;

export function invalidatePlanCatalogueCache(): void {
  planCatalogueCache = null;
}

export async function hasInvoiceInstitutionSnapshotColumn(client = prisma) {
  const now = Date.now();
  if (invoiceSnapshotColCache && now - invoiceSnapshotColCache.timestamp < COLUMN_CHECK_TTL_MS) {
    return invoiceSnapshotColCache.value;
  }
  const rows = await client.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'Invoice' AND column_name = 'institutionSnapshot') AS "exists"
  `;
  const exists = Boolean(rows[0]?.exists);
  invoiceSnapshotColCache = { value: exists, timestamp: now };
  return exists;
}

export async function hasStudentLimitColumn(client = prisma) {
  const now = Date.now();
  if (studentLimitColCache && now - studentLimitColCache.timestamp < COLUMN_CHECK_TTL_MS) {
    return studentLimitColCache.value;
  }
  const rows = await client.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'SubscriptionPlan' AND column_name = 'studentLimit') AS "exists"
  `;
  const exists = rows[0].exists;
  studentLimitColCache = { value: exists, timestamp: now };
  return exists;
}

export async function hasBillingDocumentColumns(client = prisma) {
  const rows = await client.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS count FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND ((table_name = 'Invoice' AND column_name = 'description')
        OR (table_name = 'Payment' AND column_name = 'providerOrderId'))
  `;
  return Number(rows[0].count) === 2;
}

function parsePlanConfigMap(raw: unknown): Record<string, Partial<PlanExtendedConfig>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, Partial<PlanExtendedConfig>>;
}

export async function getPlanCatalogue(): Promise<PlanCatalogue> {
  const now = Date.now();
  if (planCatalogueCache && now - planCatalogueCache.timestamp < PLAN_CATALOGUE_TTL_MS) {
    return planCatalogueCache.data;
  }
  const studentLimitAvailable = await hasStudentLimitColumn();
  const [plans, features, configSetting] = await Promise.all([
    prisma.subscriptionPlan.findMany({
      where: { archivedAt: null },
      orderBy: [{ price: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        billingCycle: true,
        customCycleDays: true,
        price: true,
        currency: true,
        storageLimitMb: true,
        institutionTypes: true,
        isActive: true,
        ...(studentLimitAvailable ? { studentLimit: true } : {}),
        features: { select: { featureId: true, enabled: true, limitValue: true } },
        _count: { select: { subscriptions: true } },
      },
    }),
    prisma.platformFeature.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, code: true, isAvailable: true } }),
    prisma.platformSetting.findUnique({ where: { key: PLAN_EXTENDED_CONFIG_SETTING_KEY }, select: { value: true } }).catch(() => null),
  ]);

  const configMap = parsePlanConfigMap(configSetting?.value);

  const catalogue: PlanCatalogue = {
    studentLimitAvailable,
    features,
    plans: plans.filter((plan) => !isInternalTestSubscriptionPlan(plan)).map((plan) => {
      const price = Number(plan.price);
      const ext = configMap[plan.id] ?? {};
      const planCategory = inferPlanCategory({
        code: plan.code,
        name: plan.name,
        price,
        explicitCategory: ext.category,
      });
      const isTrial = planCategory === "TRIAL" || isTrialPlanCode(plan.code);
      const isLegacyFreeTrial =
        plan.code.trim().toUpperCase() === "FREE_TRIAL" || isTrialPlanName(plan.name) && plan.name.trim().toLowerCase() === "free trial";

      return {
        ...plan,
        name: normalizePlanDisplayName(plan.name, plan.code),
        price,
        storageLimitMb: plan.storageLimitMb === null ? null : Number(plan.storageLimitMb),
        studentLimit: "studentLimit" in plan && typeof plan.studentLimit === "number" ? plan.studentLimit : null,
        institutionTypes: plan.institutionTypes.filter(
          (type): type is "COLLEGE" | "SCHOOL" | "ACADEMY" =>
            type === "COLLEGE" || type === "SCHOOL" || type === "ACADEMY",
        ),
        subscriptionCount: plan._count.subscriptions,
        planCategory,
        trialDurationDays:
          typeof ext.trialDurationDays === "number" && ext.trialDurationDays > 0
            ? ext.trialDurationDays
            : isTrial
              ? (plan.customCycleDays ?? DEFAULT_TRIAL_DURATION_DAYS)
              : null,
        institutionCapacity:
          typeof ext.institutionCapacity === "number" && ext.institutionCapacity > 0
            ? ext.institutionCapacity
            : null,
        renewalConfig: {
          autoRenew: ext.renewalConfig?.autoRenew ?? DEFAULT_RENEWAL_CONFIG.autoRenew,
          gracePeriodDays: ext.renewalConfig?.gracePeriodDays ?? DEFAULT_RENEWAL_CONFIG.gracePeriodDays,
          reminderDaysBeforeExpiry: ext.renewalConfig?.reminderDaysBeforeExpiry ?? DEFAULT_RENEWAL_CONFIG.reminderDaysBeforeExpiry,
        },
        isLegacyFreeTrial,
      };
    }),
  };
  planCatalogueCache = { data: catalogue, timestamp: Date.now() };
  return catalogue;
}

export async function getInvoiceRegister(
  institutionId?: string,
  requestedPage = 1,
  paymentInvoiceId?: string,
  requestedPaymentPage = 1,
  client = prisma,
) {
  const where = institutionId ? { institutionId } : undefined;
  const pageSize = 25;
  const total = await client.invoice.count({ where });
  const invoiceSnapshotAvailable = await hasInvoiceInstitutionSnapshotColumn(client);
  const page = Math.min(Math.max(1, Number.isSafeInteger(requestedPage) ? requestedPage : 1), Math.max(1, Math.ceil(total / pageSize)));
  const invoices = await client.invoice.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true, invoiceNumber: true, status: true, total: true, currency: true, issuedAt: true, dueAt: true,
      ...(invoiceSnapshotAvailable ? { institutionSnapshot: true } : {}),
      institution: { select: { name: true } },
      subscription: { select: { plan: { select: { name: true } } } },
      _count: { select: { payments: true } },
      payments: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10, select: { id: true, status: true, amount: true, currency: true, providerReference: true, paidAt: true } },
    },
  });
  const paymentPage = Math.min(Math.max(1, Number.isSafeInteger(requestedPaymentPage) ? requestedPaymentPage : 1), 1000000);
  const selected = invoices.find((invoice) => invoice.id === paymentInvoiceId);
  if (selected && paymentPage > 1) {
    selected.payments = await client.payment.findMany({
      where: { invoiceId: selected.id, ...(institutionId ? { invoice: { institutionId } } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (Math.min(paymentPage, Math.max(1, Math.ceil(selected._count.payments / 10))) - 1) * 10,
      take: 10,
      select: { id: true, status: true, amount: true, currency: true, providerReference: true, paidAt: true },
    });
  }
  const selectedPaymentPage = selected ? Math.min(paymentPage, Math.max(1, Math.ceil(selected._count.payments / 10))) : 1;
  return { page, total, pageSize, selectedPaymentPage, invoices: invoices.map((invoice) => ({
    ...invoice, institutionName: getHistoricalInstitutionName(invoice.institution, "institutionSnapshot" in invoice ? invoice.institutionSnapshot : null), total: Number(invoice.total), issuedAt: invoice.issuedAt?.toISOString() ?? null, dueAt: invoice.dueAt?.toISOString() ?? null,
    payments: invoice.payments.map((payment) => ({ ...payment, amount: Number(payment.amount), paidAt: payment.paidAt?.toISOString() ?? null })),
  })) };
}
