import "server-only";
import { randomUUID } from "node:crypto";

import db from "@/lib/db";
import { countInstitutionStudents } from "@/lib/billing/student-usage";
import { hasStudentLimitColumn } from "@/lib/subscriptions/management-data";
import { planCompatibilityWhere } from "@/lib/institution-type-config";
import { availablePlanCodeFilter } from "@/lib/subscriptions/plan-availability";

async function timedQuery<T>(correlationId: string, operation: string, query: () => Promise<T>) {
  const startedAt = performance.now();
  try {
    return await query();
  } finally {
    console.info("[SubscriptionPlans][timing]", {
      correlationId,
      operation,
      elapsedMs: Math.round((performance.now() - startedAt) * 100) / 100,
    });
  }
}

export async function getInstitutionBillingData(institutionId: string, correlationId = randomUUID()) {
  const [institution, studentLimitAvailable] = await Promise.all([
    timedQuery(correlationId, "institution.lookup", () => db.platformInstitution.findFirst({
      where: { id: institutionId, archivedAt: null },
      select: { id: true, name: true, type: true },
    })),
    timedQuery(correlationId, "schema.student_limit_capability", hasStudentLimitColumn),
  ]);
  if (!institution) return null;

  const now = new Date();
  const planSelect = {
    name: true,
    price: true,
    currency: true,
    billingCycle: true,
    customCycleDays: true,
    storageLimitMb: true,
    ...(studentLimitAvailable ? { studentLimit: true } : {}),
  } as const;
  const [plans, subscriptions, registeredStudents, currentSubscription] = await Promise.all([
    timedQuery(correlationId, "plans.available", () => db.subscriptionPlan.findMany({
      where: { isActive: true, archivedAt: null, ...availablePlanCodeFilter(), ...planCompatibilityWhere(institution.type) },
      orderBy: { price: "asc" },
      take: 100,
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        currency: true,
        billingCycle: true,
        customCycleDays: true,
        storageLimitMb: true,
        ...(studentLimitAvailable ? { studentLimit: true } : {}),
        features: {
          where: { enabled: true, feature: { isAvailable: true } },
          include: { feature: { select: { name: true } } },
        },
      },
    })),
    timedQuery(correlationId, "subscriptions.history", () => db.institutionSubscription.findMany({
      where: { institutionId: institution.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        planId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        plan: { select: planSelect },
      },
    })),
    timedQuery(correlationId, "students.capacity_count", () => countInstitutionStudents(db, institution.id)),
    timedQuery(correlationId, "subscription.current", () => db.institutionSubscription.findFirst({
      where: {
        institutionId: institution.id,
        status: { in: ["ACTIVE", "TRIALING"] },
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      orderBy: { startsAt: "desc" },
      select: { plan: { select: planSelect } },
    })),
  ]);

  return {
    institutionName: institution.name,
    usage: {
      registeredStudents,
      studentLimitAvailable,
      activePlanName: currentSubscription?.plan.name ?? null,
      studentLimit: currentSubscription && "studentLimit" in currentSubscription.plan
        ? currentSubscription.plan.studentLimit
        : null,
      planPrice: currentSubscription ? Number(currentSubscription.plan.price) : null,
      planCurrency: currentSubscription?.plan.currency ?? null,
      billingCycle: currentSubscription?.plan.billingCycle ?? null,
      customCycleDays: currentSubscription?.plan.customCycleDays ?? null,
      storageLimitMb: currentSubscription?.plan.storageLimitMb?.toString() ?? null,
      hasActivePlan: currentSubscription !== null,
    },
    plans: plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      description: plan.description,
      price: Number(plan.price),
      currency: plan.currency,
      billingCycle: plan.billingCycle,
      customCycleDays: plan.customCycleDays,
      studentLimit: "studentLimit" in plan ? plan.studentLimit : null,
      storageLimitMb: plan.storageLimitMb?.toString() ?? null,
      features: plan.features.map((item) => item.feature.name),
    })),
    subscriptions: subscriptions.map((subscription) => ({
      id: subscription.id,
      planId: subscription.planId,
      planName: subscription.plan.name,
      planPrice: Number(subscription.plan.price),
      planCurrency: subscription.plan.currency,
      billingCycle: subscription.plan.billingCycle,
      customCycleDays: subscription.plan.customCycleDays,
      studentLimit: "studentLimit" in subscription.plan ? subscription.plan.studentLimit : null,
      storageLimitMb: subscription.plan.storageLimitMb?.toString() ?? null,
      status: subscription.status,
      startsAt: subscription.startsAt.toISOString(),
      endsAt: subscription.endsAt?.toISOString() ?? null,
    })),
    invoices: [],
  };
}

export async function getInstitutionBillingInvoices(institutionId: string) {
  const invoices = await timedQuery(randomUUID(), "invoices.history_deferred", () => db.invoice.findMany({
    where: { institutionId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      invoiceNumber: true,
      description: true,
      total: true,
      currency: true,
      status: true,
      createdAt: true,
      payments: {
        orderBy: { createdAt: "desc" },
        select: { amount: true, currency: true, status: true, provider: true, createdAt: true },
      },
    },
  }));
  return invoices.map((invoice) => ({
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    description: invoice.description,
    total: Number(invoice.total),
    currency: invoice.currency,
    status: invoice.status,
    createdAt: invoice.createdAt.toISOString(),
    payments: invoice.payments.map((payment) => ({
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
      provider: payment.provider,
      createdAt: payment.createdAt.toISOString(),
    })),
  }));
}
