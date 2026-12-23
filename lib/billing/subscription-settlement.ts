import "server-only";
import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { BillingIntegrationError, getRazorpayProvider } from "@/lib/billing/razorpay";
import {
  getTrialEnd,
  getSubscriptionEnd,
  InvalidBillingCycleError,
  isTrialPlanCode,
} from "@/lib/billing/subscription-period";
import type { SubscriptionPlanCycle } from "@/lib/billing/subscription-period";
export { getSubscriptionEnd } from "@/lib/billing/subscription-period";

export async function applySubscriptionPurchase(
  tx: Prisma.TransactionClient,
  input: {
    institutionId: string;
    invoiceId: string;
    planId: string;
    renewalSubscriptionId: string | null;
    cycle?: SubscriptionPlanCycle;
    paymentId: string | null;
    paidAt: Date;
  },
) {
  await tx.$queryRaw`SELECT id FROM "Institution" WHERE id = ${input.institutionId}::uuid FOR UPDATE`;
  const plan = await tx.subscriptionPlan.findUnique({
    where: { id: input.planId },
    select: { id: true, name: true, code: true, billingCycle: true, customCycleDays: true },
  });
  if (!plan) {
    throw new BillingIntegrationError("The subscription plan no longer exists.", 409, "PLAN_NOT_FOUND");
  }
  const cycle = input.cycle ?? plan;
  const isTrial = isTrialPlanCode(plan.code);
  const calculateEnd = (start: Date) =>
    isTrial
      ? getTrialEnd(start, plan.customCycleDays ?? undefined)
      : getSubscriptionEnd(start, cycle);

  let appliedPeriod: {
    subscriptionId: string;
    startsAt: Date;
    endsAt: Date;
    eventAction: string;
  } | null = null;
  let requestedEndsAt: Date | null = null;
  if (input.renewalSubscriptionId) {
    if (isTrial) {
      throw new BillingIntegrationError("The trial plan cannot be renewed.", 409, "FREE_TRIAL_NOT_RENEWABLE");
    }
    const existing = await tx.institutionSubscription.findFirst({
      where: {
        id: input.renewalSubscriptionId,
        institutionId: input.institutionId,
        planId: input.planId,
        status: { in: ["ACTIVE", "EXPIRED", "PAST_DUE"] },
      },
      select: { id: true, startsAt: true, endsAt: true },
    });
    if (existing?.endsAt) {
      const startsAt = existing.endsAt > input.paidAt ? existing.endsAt : input.paidAt;
      let endsAt: Date;
      try {
        endsAt = calculateEnd(startsAt);
      } catch (error) {
        if (error instanceof InvalidBillingCycleError) {
          throw new BillingIntegrationError(error.message, 409, "INVALID_BILLING_CYCLE");
        }
        throw error;
      }
      const overlap = await tx.institutionSubscription.findFirst({
        where: {
          institutionId: input.institutionId, id: { not: existing.id }, status: { in: ["ACTIVE", "TRIALING"] },
          startsAt: { lt: endsAt }, OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }],
        },
        select: { id: true },
      });
      if (overlap) throw new BillingIntegrationError("The renewal overlaps another subscription.", 409, "SUBSCRIPTION_PERIOD_CONFLICT");
      await tx.institutionSubscription.update({
        where: { id: existing.id },
        data: { status: "ACTIVE", endsAt, renewsAt: endsAt, cancelledAt: null },
        select: { id: true },
      });
      appliedPeriod = {
        subscriptionId: existing.id,
        startsAt,
        endsAt,
        eventAction: "RENEWED",
      };
    }
  }

  if (!appliedPeriod) {
    const activeSubscriptions = await tx.institutionSubscription.findMany({
      where: {
        institutionId: input.institutionId,
        status: { in: ["ACTIVE", "TRIALING"] },
        OR: [{ endsAt: null }, { endsAt: { gt: input.paidAt } }],
      },
      select: { id: true, startsAt: true, endsAt: true },
    });
    if (activeSubscriptions.some((subscription) => subscription.startsAt > input.paidAt && subscription.endsAt === null)) {
      throw new BillingIntegrationError("A scheduled subscription has no expiry and requires administrator review.", 409, "SUBSCRIPTION_PERIOD_CONFLICT");
    }
    for (const item of activeSubscriptions.filter((subscription) => subscription.endsAt === null)) {
      await tx.institutionSubscription.update({
        where: { id: item.id },
        data: { status: "CANCELED", cancelledAt: input.paidAt },
        select: { id: true },
      });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: item.id,
          action: "REPLACED_BY_PAID_PLAN",
          details: { replacementPlanId: input.planId, invoiceId: input.invoiceId },
        },
      });
    }
    const startsAt = activeSubscriptions.reduce(
      (latest, item) => item.endsAt && item.endsAt > latest ? item.endsAt : latest,
      input.paidAt,
    );
    const pending = await tx.institutionSubscription.findMany({
      where: { institutionId: input.institutionId, planId: input.planId, status: "PAST_DUE", endsAt: null },
      select: { id: true },
      take: 2,
    });
    if (pending.length > 1) {
      throw new BillingIntegrationError("Multiple pending assignments require administrator review.", 409, "DUPLICATE_PENDING_SUBSCRIPTIONS");
    }
    if (pending.length === 1) {
      const assignmentEvent = await tx.subscriptionEvent.findFirst({
        where: { subscriptionId: pending[0].id },
        orderBy: { createdAt: "desc" },
        select: { details: true },
      });
      const requestedEndText = readMetadataObject(assignmentEvent?.details).requestedEndsAt;
      if (typeof requestedEndText === "string") {
        const parsedEnd = new Date(requestedEndText);
        if (!Number.isNaN(parsedEnd.getTime())) requestedEndsAt = parsedEnd;
      }
    }
    let endsAt: Date;
    try {
      endsAt = requestedEndsAt && requestedEndsAt > startsAt && requestedEndsAt > input.paidAt
        ? requestedEndsAt
        : calculateEnd(startsAt);
    } catch (error) {
      if (error instanceof InvalidBillingCycleError) {
        throw new BillingIntegrationError(error.message, 409, "INVALID_BILLING_CYCLE");
      }
      throw error;
    }
    let subscription: { id: string };
    if (pending.length === 1) {
      const updated = await tx.institutionSubscription.updateMany({
        where: { id: pending[0].id, status: "PAST_DUE", endsAt: null },
        data: { status: "ACTIVE", startsAt, endsAt, renewsAt: endsAt, cancelledAt: null },
      });
      if (updated.count !== 1) throw new BillingIntegrationError("The pending assignment changed during payment settlement.", 409, "PENDING_SUBSCRIPTION_CONFLICT");
      subscription = pending[0];
    } else {
      subscription = await tx.institutionSubscription.create({
        data: {
          institutionId: input.institutionId,
          planId: input.planId,
          status: "ACTIVE",
          startsAt,
          endsAt,
          renewsAt: endsAt,
        },
        select: { id: true },
      });
    }
    appliedPeriod = {
      subscriptionId: subscription.id,
      startsAt,
      endsAt,
      eventAction: pending.length ? "ASSIGNMENT_PAID" : "PURCHASED",
    };
  }

  if (!appliedPeriod) {
    throw new BillingIntegrationError("The subscription period could not be calculated.", 409, "SUBSCRIPTION_PERIOD_FAILED");
  }
  const { subscriptionId, startsAt, endsAt, eventAction } = appliedPeriod;
  await tx.subscriptionEvent.create({
    data: {
      subscriptionId,
      action: eventAction,
      details: {
        invoiceId: input.invoiceId,
        planId: input.planId,
        paymentId: input.paymentId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        requestedEndsAt: requestedEndsAt?.toISOString() ?? null,
      },
    },
  });
  await tx.invoice.update({
    where: { id: input.invoiceId },
    data: { status: "PAID", paidAt: input.paidAt, subscriptionId },
    select: { id: true },
  });

  return { subscriptionId, startsAt, endsAt };
}

export type SettleCapturedSubscriptionPaymentInput = {
  orderId: string;
  paymentId: string;
  amount: number;
  currency: string;
  expectedInstitutionId?: string | null;
  expectedInvoiceId?: string | null;
  allowFailedOrderRetry?: boolean;
};

function readMetadataObject(metadata: unknown): Prisma.JsonObject {
  return metadata && typeof metadata === "object" && !Array.isArray(metadata)
    ? (metadata as Prisma.JsonObject)
    : {};
}

function getRecordedFailedPaymentIds(metadata: Prisma.JsonObject): Set<string> {
  const ids = new Set<string>();
  if (typeof metadata.lastFailedPaymentId === "string" && metadata.lastFailedPaymentId) {
    ids.add(metadata.lastFailedPaymentId);
  }
  if (Array.isArray(metadata.failedPaymentIds)) {
    for (const item of metadata.failedPaymentIds) {
      if (typeof item === "string" && item) {
        ids.add(item);
      }
    }
  }
  return ids;
}

export async function settleCapturedSubscriptionPaymentInTransaction(
  tx: Prisma.TransactionClient,
  input: SettleCapturedSubscriptionPaymentInput,
) {
  const provider = getRazorpayProvider();
  const initialPayment = await tx.payment.findUnique({
    where: { providerOrderId: input.orderId },
    include: { invoice: true },
  });
  if (!initialPayment || initialPayment.provider !== provider) {
    throw new BillingIntegrationError("The payment order was not found.", 404, "PAYMENT_ORDER_NOT_FOUND");
  }
  if (!initialPayment.invoice.institutionId) {
    throw new BillingIntegrationError("This invoice is retained as historical billing data and cannot be settled.", 409, "INVOICE_INSTITUTION_ARCHIVED");
  }
  if (input.expectedInstitutionId && initialPayment.invoice.institutionId !== input.expectedInstitutionId) {
    throw new BillingIntegrationError("Payment institution metadata does not match the invoice.", 409, "PAYMENT_TENANT_MISMATCH");
  }
  if (input.expectedInvoiceId && initialPayment.invoiceId !== input.expectedInvoiceId) {
    throw new BillingIntegrationError("Payment invoice metadata does not match the order.", 409, "PAYMENT_INVOICE_MISMATCH");
  }

  const rawTx = tx as unknown as {
    $queryRaw?: (query: Prisma.Sql) => Promise<unknown>;
  };
  if (typeof rawTx.$queryRaw === "function") {
    await rawTx.$queryRaw(
      Prisma.sql`SELECT id FROM "Institution" WHERE id = ${initialPayment.invoice.institutionId}::uuid FOR UPDATE`,
    );
    await rawTx.$queryRaw(
      Prisma.sql`SELECT id FROM "Invoice" WHERE id = ${initialPayment.invoiceId}::uuid FOR UPDATE`,
    );
  }

  const payment = typeof rawTx.$queryRaw === "function"
    ? await tx.payment.findUnique({
        where: { providerOrderId: input.orderId },
        include: { invoice: true },
      })
    : initialPayment;
  if (!payment || payment.provider !== provider) {
    throw new BillingIntegrationError("The payment order was not found.", 404, "PAYMENT_ORDER_NOT_FOUND");
  }
  if (!payment.invoice.institutionId) {
    throw new BillingIntegrationError("This invoice is retained as historical billing data and cannot be settled.", 409, "INVOICE_INSTITUTION_ARCHIVED");
  }
  if (input.expectedInstitutionId && payment.invoice.institutionId !== input.expectedInstitutionId) {
    throw new BillingIntegrationError("Payment institution metadata does not match the invoice.", 409, "PAYMENT_TENANT_MISMATCH");
  }
  if (input.expectedInvoiceId && payment.invoiceId !== input.expectedInvoiceId) {
    throw new BillingIntegrationError("Payment invoice metadata does not match the order.", 409, "PAYMENT_INVOICE_MISMATCH");
  }

  if (payment.status === "SUCCEEDED") {
    if (payment.providerReference === input.paymentId) return { alreadyProcessed: true };
    throw new BillingIntegrationError("This order has already been settled with another payment.", 409, "ORDER_ALREADY_SETTLED");
  }
  if (payment.status === "REFUNDED") {
    throw new BillingIntegrationError("This payment has already been refunded and cannot be settled.", 409, "PAYMENT_ALREADY_REFUNDED");
  }
  if (payment.invoice.status === "PAID") {
    throw new BillingIntegrationError("This invoice has already been paid.", 409, "INVOICE_ALREADY_PAID");
  }
  if (payment.invoice.status !== "ISSUED") {
    throw new BillingIntegrationError("This invoice is no longer open for payment.", 409, "INVOICE_NOT_SETTLEABLE");
  }

  const metadata = readMetadataObject(payment.metadata);
  const failedPaymentIds = getRecordedFailedPaymentIds(metadata);
  if (failedPaymentIds.has(input.paymentId)) {
    throw new BillingIntegrationError("This failed payment cannot be replayed as a captured payment.", 409, "PAYMENT_FAILED_REPLAY");
  }
  if (payment.status === "FAILED") {
    if (input.allowFailedOrderRetry !== true) {
      throw new BillingIntegrationError(
        "This order was marked failed and cannot be settled without retry verification.",
        409,
        "PAYMENT_NOT_RETRYABLE",
      );
    }
    if (payment.providerReference !== null && payment.providerReference !== input.paymentId) {
      throw new BillingIntegrationError("This order has already been settled with another payment.", 409, "ORDER_ALREADY_SETTLED");
    }
  } else if (payment.status !== "PENDING") {
    throw new BillingIntegrationError("This payment cannot be settled from its current state.", 409, "PAYMENT_NOT_SETTLEABLE");
  }

  const inputCurrency = input.currency.trim().toUpperCase();
  const paymentCurrency = payment.currency.trim().toUpperCase();
  const invoiceCurrency = payment.invoice.currency.trim().toUpperCase();
  if (
    !Number.isInteger(input.amount) ||
    input.amount <= 0 ||
    inputCurrency !== "INR" ||
    paymentCurrency !== inputCurrency ||
    invoiceCurrency !== inputCurrency ||
    Math.round(Number(payment.amount) * 100) !== input.amount ||
    Math.round(Number(payment.invoice.total) * 100) !== input.amount
  ) {
    throw new BillingIntegrationError("The payment amount or currency does not match the invoice.", 409, "PAYMENT_AMOUNT_MISMATCH");
  }

  const planId = typeof metadata.planId === "string" ? metadata.planId : "";
  const billingCycle = (["MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"] as const).find(
    (cycle) => cycle === metadata.billingCycle,
  );
  const customCycleDays = typeof metadata.customCycleDays === "number" && Number.isInteger(metadata.customCycleDays)
    ? metadata.customCycleDays
    : null;
  const renewalSubscriptionId = typeof metadata.renewalSubscriptionId === "string"
    ? metadata.renewalSubscriptionId
    : null;
  if (!planId) {
    throw new BillingIntegrationError("The payment is missing its subscription plan reference.", 409, "PAYMENT_PLAN_MISSING");
  }

  const paidAt = new Date();
  const allowedStatuses: ("PENDING" | "FAILED")[] = input.allowFailedOrderRetry
    ? ["PENDING", "FAILED"]
    : ["PENDING"];
  const updatedMetadata: Prisma.InputJsonObject | undefined = payment.status === "FAILED"
    ? {
        ...metadata,
        recoveredFromFailedAttempt: true,
        recoveredPaymentId: input.paymentId,
        recoveredAt: paidAt.toISOString(),
      }
    : undefined;
  const updated = await tx.payment.updateMany({
    where: { id: payment.id, status: { in: allowedStatuses }, providerReference: null },
    data: {
      status: "SUCCEEDED",
      providerReference: input.paymentId,
      failureReason: null,
      paidAt,
      ...(updatedMetadata ? { metadata: updatedMetadata } : {}),
    },
  });
  if (updated.count !== 1) {
    const current = await tx.payment.findUnique({ where: { id: payment.id }, select: { status: true, providerReference: true } });
    if (current?.status === "SUCCEEDED" && current.providerReference === input.paymentId) {
      return { alreadyProcessed: true };
    }
    throw new BillingIntegrationError("The payment order could not be settled.", 409, "PAYMENT_SETTLEMENT_CONFLICT");
  }

  const invoiceInstitutionId = payment.invoice.institutionId;
  const purchase = await applySubscriptionPurchase(tx, {
    institutionId: invoiceInstitutionId,
    invoiceId: payment.invoiceId,
    planId,
    renewalSubscriptionId,
    ...(billingCycle ? { cycle: { billingCycle, customCycleDays } } : {}),
    paymentId: input.paymentId,
    paidAt,
  });
  await tx.subscriptionCheckoutRequest.updateMany({
    where: {
      invoiceId: payment.invoiceId,
      institutionId: invoiceInstitutionId,
      status: { in: ["READY", "ORDER_CREATING", "ORDER_CREATED", "OUTCOME_UNKNOWN"] },
    },
    data: { status: "COMPLETED" },
  });
  return { alreadyProcessed: false, ...purchase };
}

export async function settleCapturedSubscriptionPayment(input: SettleCapturedSubscriptionPaymentInput) {
  return db.$transaction((tx) => settleCapturedSubscriptionPaymentInTransaction(tx, input));
}

export async function markSubscriptionPaymentFailedInTransaction(
  tx: Prisma.TransactionClient,
  orderId: string,
  reason: string | null,
  failedPaymentId?: string | null,
  expectedInstitutionId?: string | null,
) {
  const provider = getRazorpayProvider();
  const sanitizedReason = (reason || "Payment failed").slice(0, 300);
  const rawTx = tx as unknown as {
    $queryRaw?: (query: Prisma.Sql) => Promise<unknown>;
  };
  const canInspectPayment = typeof (tx.payment as unknown as { findUnique?: unknown })?.findUnique === "function";

  if (!failedPaymentId && !expectedInstitutionId && typeof rawTx.$queryRaw !== "function" && !canInspectPayment) {
    const result = await tx.payment.updateMany({
      where: { providerOrderId: orderId, provider, status: "PENDING", providerReference: null },
      data: {
        status: "FAILED",
        failureReason: sanitizedReason,
      },
    });
    return result.count;
  }

  const initial = canInspectPayment
    ? await tx.payment.findUnique({
        where: { providerOrderId: orderId },
        include: { invoice: { select: { id: true, institutionId: true, status: true } } },
      })
    : null;
  if (canInspectPayment) {
    if (!initial || initial.provider !== provider) return 0;
    if (expectedInstitutionId && initial.invoice.institutionId !== expectedInstitutionId) {
      throw new BillingIntegrationError("Payment institution metadata does not match the invoice.", 409, "PAYMENT_TENANT_MISMATCH");
    }
    if (typeof rawTx.$queryRaw === "function") {
      await rawTx.$queryRaw(
        Prisma.sql`SELECT id FROM "Invoice" WHERE id = ${initial.invoice.id}::uuid FOR UPDATE`,
      );
    }
  }

  const locked = typeof rawTx.$queryRaw === "function" && canInspectPayment
    ? await tx.payment.findUnique({
        where: { providerOrderId: orderId },
        include: { invoice: { select: { id: true, institutionId: true, status: true } } },
      })
    : initial;

  if (canInspectPayment) {
    if (!locked || locked.provider !== provider) return 0;
    if (
      locked.status === "SUCCEEDED" ||
      locked.status === "REFUNDED" ||
      locked.providerReference !== null ||
      locked.invoice.status === "PAID"
    ) {
      return 0;
    }
    const metadata = readMetadataObject(locked.metadata);
    let updatedMetadata: Prisma.InputJsonObject | undefined;
    if (failedPaymentId) {
      const ids = Array.from(getRecordedFailedPaymentIds(metadata));
      if (!ids.includes(failedPaymentId)) {
        ids.push(failedPaymentId);
      }
      updatedMetadata = {
        ...metadata,
        lastFailedPaymentId: failedPaymentId,
        failedPaymentIds: ids.slice(-20),
      };
    }
    const allowedStatuses: ("PENDING" | "FAILED")[] = failedPaymentId
      ? ["PENDING", "FAILED"]
      : ["PENDING"];
    const result = await tx.payment.updateMany({
      where: {
        id: locked.id,
        provider,
        status: { in: allowedStatuses },
        providerReference: null,
      },
      data: {
        status: "FAILED",
        failureReason: sanitizedReason,
        ...(updatedMetadata ? { metadata: updatedMetadata } : {}),
      },
    });
    return result.count;
  }

  const result = await tx.payment.updateMany({
    where: { providerOrderId: orderId, provider, status: "PENDING", providerReference: null },
    data: {
      status: "FAILED",
      failureReason: sanitizedReason,
    },
  });
  return result.count;
}

export async function markSubscriptionPaymentFailed(
  orderId: string,
  reason: string | null,
  options?: { failedPaymentId?: string | null; expectedInstitutionId?: string | null },
) {
  return db.$transaction((tx) =>
    markSubscriptionPaymentFailedInTransaction(
      tx,
      orderId,
      reason,
      options?.failedPaymentId ?? null,
      options?.expectedInstitutionId ?? null,
    ),
  );
}
