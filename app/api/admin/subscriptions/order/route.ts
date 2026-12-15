import { NextRequest } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import {
  BillingIntegrationError,
  createRazorpayOrder,
  getSubscriptionRazorpayConfiguration,
} from "@/lib/billing/razorpay";
import { createAndPersistOrder } from "@/lib/billing/order-persistence";
import { FREE_TRIAL_PLAN_CODE, TRIAL_PLAN_CODE, isTrialPlanCode } from "@/lib/billing/subscription-period";
import { applySubscriptionPurchase } from "@/lib/billing/subscription-settlement";
import {
  fingerprintCheckoutIntent,
  fingerprintCheckoutRequest,
  hashCheckoutIdempotencyKey,
} from "@/lib/subscriptions/checkout-idempotency";
import { reconcileSubscriptionOrderByReceipt } from "@/lib/billing/subscription-order-recovery";
import { isPlanCompatible } from "@/lib/institution-type-config";
import { billingJson } from "@/lib/billing/api-response";
import { availablePlanCodeFilter } from "@/lib/subscriptions/plan-availability";

const requestSchema = z.object({
  planId: z.uuid(),
  renewalSubscriptionId: z.uuid().nullable().optional(),
  idempotencyKey: z.uuid(),
});

function elapsedMs(startedAt: number) {
  return Math.round((performance.now() - startedAt) * 100) / 100;
}

async function timedOperation<T>(
  correlationId: string,
  operation: string,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    console.info("[SubscriptionBilling][timing]", { correlationId, operation, elapsedMs: elapsedMs(startedAt) });
  }
}

function errorResponse(error: unknown, correlationId: string, requestStartedAt: number) {
  const headers = { "X-Correlation-ID": correlationId };
  const providerFailure = error instanceof BillingIntegrationError ? error.providerFailure : undefined;
  const commonLog = {
    correlationId,
    operation: "subscription_order.create",
    code: error instanceof BillingIntegrationError ? error.code : undefined,
    elapsedMs: elapsedMs(requestStartedAt),
    upstreamStatus: providerFailure?.upstreamStatus,
    providerCode: providerFailure?.providerCode,
    providerDescription: providerFailure?.providerDescription,
    providerElapsedMs: providerFailure?.elapsedMs,
    orderOutcome: error instanceof BillingIntegrationError ? error.orderOutcome : undefined,
  };

  if (error instanceof BillingIntegrationError) {
    console.error("[SubscriptionBilling] Order request failed", commonLog);
    return billingJson({ success: false, error: error.message, code: error.code }, { status: error.statusCode, headers });
  }
  if (error instanceof UnauthorizedError) {
    console.warn("[SubscriptionBilling] Order request rejected", { ...commonLog, category: "AUTHENTICATION" });
    return billingJson({ success: false, error: error.message }, { status: 401, headers });
  }
  if (error instanceof ForbiddenError) {
    console.warn("[SubscriptionBilling] Order request rejected", { ...commonLog, category: "AUTHORIZATION" });
    return billingJson({ success: false, error: error.message }, { status: 403, headers });
  }

  const databaseCode = error && typeof error === "object" && "code" in error && typeof error.code === "string" && /^P\d{4}$/.test(error.code)
    ? error.code
    : null;
  if (databaseCode) {
    const unavailable = ["P1000", "P1001", "P1002", "P1008", "P1017", "P2024"].includes(databaseCode);
    console.error("[SubscriptionBilling] Database operation failed", {
      ...commonLog,
      operation: "subscription_order.database",
      category: "DATABASE_FAILURE",
      databaseCode,
    });
    return billingJson({
      success: false,
      error: unavailable ? "Subscription billing records are temporarily unavailable." : "Subscription billing could not be processed.",
      code: "DATABASE_ERROR",
    }, { status: unavailable ? 503 : 500, headers });
  }

  console.error("[SubscriptionBilling] Internal order error", {
    ...commonLog,
    category: "INTERNAL_ERROR",
    name: error instanceof Error ? error.name : "UnknownError",
  });
  return billingJson({ success: false, error: "Could not start the subscription checkout.", code: "INTERNAL_ERROR" }, { status: 500, headers });
}

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();
  const requestStartedAt = performance.now();
  let created: { invoiceId: string; paymentId: string; invoiceNumber: string; checkoutRequestId: string } | null = null;
  try {
    const session = await timedOperation(correlationId, "auth.require_institution_admin", () => requireInstitutionAdminSession(req));
    const institutionId = z.uuid().safeParse(session.institutionId);
    if (!institutionId.success) {
      return billingJson({ success: false, error: "Your institution account is not linked to billing." }, { status: 403 });
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return billingJson({ success: false, error: "Invalid request body." }, { status: 400 });
    }
    const input = requestSchema.safeParse(rawBody);
    if (!input.success) {
      return billingJson({ success: false, error: "Select a valid subscription plan." }, { status: 400 });
    }

    const institution = await timedOperation(correlationId, "db.institution.lookup", () => db.platformInstitution.findFirst({
      where: { id: institutionId.data, archivedAt: null, status: { not: "SUSPENDED" } },
      select: { id: true, type: true },
    }));
    if (!institution) {
      return billingJson({ success: false, error: "This institution is unavailable for subscription billing." }, { status: 403 });
    }

    const plan = await timedOperation(correlationId, "db.plan.lookup", () => db.subscriptionPlan.findFirst({
      where: { id: input.data.planId, isActive: true, archivedAt: null, ...availablePlanCodeFilter() },
      select: {
        id: true,
        code: true,
        name: true,
        billingCycle: true,
        customCycleDays: true,
        price: true,
        currency: true,
        institutionTypes: true,
      },
    }));
    if (!plan) {
      return billingJson({ success: false, error: "The selected plan is unavailable." }, { status: 404 });
    }
    if (!isPlanCompatible(plan.institutionTypes, institution.type)) {
      return billingJson({ success: false, error: "The selected plan is not available for your institution type." }, { status: 409 });
    }

    const renewalSubscriptionId = input.data.renewalSubscriptionId ?? null;
    if (isTrialPlanCode(plan.code) && renewalSubscriptionId) {
      return billingJson({ success: false, error: "The trial plan cannot be renewed." }, { status: 409 });
    }

    const price = Number(plan.price);
    const currency = plan.currency.trim().toUpperCase();
    if (!Number.isFinite(price) || price < 0) {
      return billingJson({ success: false, error: "This plan has an invalid price." }, { status: 409 });
    }
    if (currency !== "INR") {
      return billingJson({ success: false, error: "Razorpay subscription checkout currently supports INR plans only." }, { status: 400 });
    }

    const now = new Date();
    const invoiceNumber = `SST-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const description = `${plan.name} subscription (${plan.billingCycle.toLowerCase()})`;
    const paymentConfiguration = price > 0 ? getSubscriptionRazorpayConfiguration() : null;
    const publicKeyId = paymentConfiguration?.keyId ?? null;

    const lockInstitutionForCheckout = async (tx: Prisma.TransactionClient) => {
      const rawTx = tx as unknown as {
        $queryRaw?: (query: Prisma.Sql) => Promise<unknown>;
      };
      if (typeof rawTx.$queryRaw === "function") {
        await rawTx.$queryRaw(
          Prisma.sql`SELECT id FROM "Institution" WHERE id = ${institution.id}::uuid FOR UPDATE`,
        );
      }
    };

    const assertCheckoutEligible = async (tx: Prisma.TransactionClient) => {
      if (isTrialPlanCode(plan.code)) {
        const priorTrial = await tx.institutionSubscription.findFirst({
          where: {
            institutionId: institution.id,
            OR: [{ planId: plan.id }, { plan: { code: { in: [TRIAL_PLAN_CODE, FREE_TRIAL_PLAN_CODE] } } }],
          },
          select: { id: true },
        });
        if (priorTrial) {
          throw new BillingIntegrationError("This institution has already used its trial.", 409, "FREE_TRIAL_ALREADY_USED");
        }
      }

      if (renewalSubscriptionId) {
        const renewable = await tx.institutionSubscription.findFirst({
          where: {
            id: renewalSubscriptionId,
            institutionId: institution.id,
            planId: plan.id,
            status: { in: ["ACTIVE", "EXPIRED", "PAST_DUE"] },
            endsAt: { not: null },
          },
          select: { id: true },
        });
        if (!renewable) {
          throw new BillingIntegrationError("The selected subscription cannot be renewed.", 409, "SUBSCRIPTION_NOT_RENEWABLE");
        }
      }

      const activeSubscriptions = await tx.institutionSubscription.findMany({
        where: {
          institutionId: institution.id,
          status: { in: ["ACTIVE", "TRIALING"] },
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        select: { id: true, planId: true, endsAt: true },
      });
      if (
        !renewalSubscriptionId &&
        activeSubscriptions.some((subscription) => subscription.planId === plan.id)
      ) {
        throw new BillingIntegrationError(
          "This plan is already active. Use its Renew action to extend the subscription.",
          409,
          "PLAN_ALREADY_ACTIVE",
        );
      }
      if (
        !renewalSubscriptionId &&
        activeSubscriptions.some((subscription) => subscription.endsAt === null)
      ) {
        throw new BillingIntegrationError(
          "An administrator must end the current no-expiry subscription before another plan can start.",
          409,
          "NO_EXPIRY_SUBSCRIPTION_ACTIVE",
        );
      }
    };

    if (price === 0) {
      const subscription = await db.$transaction(async (tx) => {
        await lockInstitutionForCheckout(tx);
        await assertCheckoutEligible(tx);
        const invoice = await tx.invoice.create({
          data: {
            invoiceNumber,
            institutionId: institution.id,
            subscriptionId: renewalSubscriptionId,
            description,
            currency,
            subtotal: 0,
            tax: 0,
            total: 0,
            status: "PAID",
            issuedAt: now,
            paidAt: now,
          },
          select: { id: true },
        });
        return applySubscriptionPurchase(tx, {
          institutionId: institution.id,
          invoiceId: invoice.id,
          planId: plan.id,
          renewalSubscriptionId,
          cycle: { billingCycle: plan.billingCycle, customCycleDays: plan.customCycleDays },
          paymentId: null,
          paidAt: now,
        });
      });
      return billingJson({
        success: true,
        data: { free: true, invoiceNumber, subscriptionId: subscription.subscriptionId },
      });
    }

    if (!paymentConfiguration) {
      throw new BillingIntegrationError("Subscription payment configuration is unavailable.", 503, "RAZORPAY_NOT_CONFIGURED");
    }
    const provider = paymentConfiguration.provider;
    const amount = Math.round(price * 100);
    if (!Number.isSafeInteger(amount) || amount < 100) {
      return billingJson({ success: false, error: "Razorpay requires a minimum subscription payment of INR 1.00." }, { status: 400 });
    }

    const requestHash = fingerprintCheckoutRequest({
      institutionId: institution.id,
      planId: plan.id,
      renewalSubscriptionId,
      amountMinor: amount,
      currency,
      billingCycle: plan.billingCycle,
      customCycleDays: plan.customCycleDays,
    });
    const intentHash = fingerprintCheckoutIntent({ planId: plan.id, renewalSubscriptionId });
    const idempotencyKeyHash = hashCheckoutIdempotencyKey(institution.id, input.data.idempotencyKey);
    const recentWindowStart = new Date(now.getTime() - 30 * 60 * 1000);
    const preparation = await timedOperation(correlationId, "db.checkout.prepare_transaction", () => db.$transaction(async (tx) => {
      await lockInstitutionForCheckout(tx);
      const requestInclude = {
        invoice: {
          include: {
            payments: {
              where: { provider: { in: ["RAZORPAY_TEST", "RAZORPAY_LIVE"] } },
              take: 2,
            },
          },
        },
      } satisfies Prisma.SubscriptionCheckoutRequestInclude;
      const sameKeyRequest = await tx.subscriptionCheckoutRequest.findUnique({
        where: {
          institutionId_idempotencyKeyHash: {
            institutionId: institution.id,
            idempotencyKeyHash,
          },
        },
        include: requestInclude,
      });
      if (sameKeyRequest) {
        if (sameKeyRequest.requestHash !== requestHash) {
          throw new BillingIntegrationError(
            "This checkout idempotency key was already used for a different request.",
            409,
            "IDEMPOTENCY_KEY_REUSED",
          );
        }
        return { kind: "EXISTING" as const, request: sameKeyRequest };
      }

      const activeIntent = await tx.subscriptionCheckoutRequest.findFirst({
        where: {
          institutionId: institution.id,
          intentHash,
          status: { in: ["READY", "ORDER_CREATING", "ORDER_CREATED", "OUTCOME_UNKNOWN"] },
        },
        include: requestInclude,
      });
      if (activeIntent) {
        return { kind: "EXISTING" as const, request: activeIntent };
      }

      await assertCheckoutEligible(tx);

      const recentPending = await tx.payment.findMany({
        where: {
          provider,
          status: "PENDING",
          providerOrderId: { not: null },
          providerReference: null,
          currency,
          createdAt: { gte: recentWindowStart },
          invoice: {
            institutionId: institution.id,
            status: "ISSUED",
          },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          amount: true,
          providerOrderId: true,
          metadata: true,
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              description: true,
              total: true,
              checkoutRequest: { select: { id: true } },
            },
          },
        },
      });

      const reusable = recentPending.find((candidate) => {
        if (!candidate.providerOrderId) return false;
        if (Math.round(Number(candidate.amount) * 100) !== amount) return false;
        if (Math.round(Number(candidate.invoice.total) * 100) !== amount) return false;
        if (candidate.invoice.checkoutRequest) return false;
        const meta = candidate.metadata && typeof candidate.metadata === "object" && !Array.isArray(candidate.metadata)
          ? (candidate.metadata as Record<string, unknown>)
          : {};
        return (
          meta.planId === plan.id &&
          (typeof meta.renewalSubscriptionId === "string" ? meta.renewalSubscriptionId : null) === renewalSubscriptionId &&
          meta.billingCycle === plan.billingCycle &&
          (typeof meta.customCycleDays === "number" ? meta.customCycleDays : null) === plan.customCycleDays
        );
      });

      if (reusable && reusable.providerOrderId) {
        const request = await tx.subscriptionCheckoutRequest.create({
          data: {
            institutionId: institution.id,
            requestedByUserId: session.userId,
            idempotencyKeyHash,
            requestHash,
            intentHash,
            status: "ORDER_CREATED",
            invoiceId: reusable.invoice.id,
          },
          select: { id: true },
        });
        return {
          kind: "EXISTING_ORDER" as const,
          checkoutRequestId: request.id,
          invoiceId: reusable.invoice.id,
          paymentId: reusable.id,
          orderId: reusable.providerOrderId,
          invoiceNumber: reusable.invoice.invoiceNumber,
          description: reusable.invoice.description || description,
        };
      }

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          institutionId: institution.id,
          subscriptionId: renewalSubscriptionId,
          description,
          currency,
          subtotal: price,
          tax: 0,
          total: price,
          status: "ISSUED",
          issuedAt: now,
        },
        select: { id: true },
      });
      const payment = await tx.payment.create({
        data: {
          invoiceId: invoice.id,
          amount: price,
          currency,
          provider,
          status: "PENDING",
          metadata: {
            planId: plan.id,
            renewalSubscriptionId,
            billingCycle: plan.billingCycle,
            customCycleDays: plan.customCycleDays,
          } satisfies Prisma.InputJsonObject,
        },
        select: { id: true },
      });
      const checkoutRequest = await tx.subscriptionCheckoutRequest.create({
        data: {
          institutionId: institution.id,
          requestedByUserId: session.userId,
          idempotencyKeyHash,
          requestHash,
          intentHash,
          invoiceId: invoice.id,
        },
        select: { id: true },
      });
      return {
        kind: "NEW" as const,
        checkoutRequestId: checkoutRequest.id,
        invoiceId: invoice.id,
        paymentId: payment.id,
        invoiceNumber,
        description,
      };
    }));

    if (preparation.kind === "EXISTING_ORDER") {
      return billingJson({
        success: true,
        data: {
          free: false,
          reused: true,
          keyId: publicKeyId,
          orderId: preparation.orderId,
          amount,
          currency,
          invoiceNumber: preparation.invoiceNumber,
          description: preparation.description,
        },
      });
    }

    if (preparation.kind === "EXISTING") {
      const request = preparation.request;
      const payment = request.invoice.payments.length === 1 ? request.invoice.payments[0] : null;
      if (request.status === "COMPLETED") {
        return billingJson({
          success: true,
          data: { free: false, completed: true, invoiceNumber: request.invoice.invoiceNumber },
        });
      }
      if (request.status === "FAILED") {
        return billingJson(
          {
            success: false,
            error: "This checkout request is closed. Start a new checkout to retry.",
            code: "CHECKOUT_REQUEST_CLOSED",
          },
          { status: 409 },
        );
      }
      if (!payment) {
        throw new BillingIntegrationError("The checkout payment record is unavailable.", 409, "CHECKOUT_PAYMENT_MISSING");
      }
      if (payment.provider !== provider) {
        throw new BillingIntegrationError(
          "An existing checkout belongs to another Razorpay mode. Contact support before changing payment modes.",
          409,
          "CHECKOUT_MODE_MISMATCH",
        );
      }
      if (request.status === "READY") {
        const claimed = await db.subscriptionCheckoutRequest.updateMany({
          where: { id: request.id, status: "READY" },
          data: { status: "ORDER_CREATING" },
        });
        if (claimed.count !== 1) {
          throw new BillingIntegrationError("The checkout request is already being processed.", 409, "CHECKOUT_IN_PROGRESS");
        }
        created = {
          invoiceId: request.invoiceId,
          paymentId: payment.id,
          invoiceNumber: request.invoice.invoiceNumber,
          checkoutRequestId: request.id,
        };
        const order = await timedOperation(correlationId, "order.provider_and_persist", () => createAndPersistOrder({
          invoiceNumber: request.invoice.invoiceNumber,
          create: () => createRazorpayOrder({
            amount,
            currency,
            receipt: request.invoice.invoiceNumber,
            notes: { invoice_id: request.invoiceId, institution_id: institution.id },
          }, { correlationId, operation: "razorpay.order.create" }),
          persist: async (orderId) => (await db.payment.updateMany({
            where: {
              id: payment.id,
              provider,
              status: "PENDING",
              providerOrderId: null,
            },
            data: { providerOrderId: orderId },
          })).count,
          lookup: async () => (await db.payment.findUnique({
            where: { id: payment.id },
            select: { providerOrderId: true },
          }))?.providerOrderId,
          recover: async () => {
            const orderId = await reconcileSubscriptionOrderByReceipt({
              invoiceId: request.invoiceId,
              institutionId: institution.id,
              correlationId,
            });
            return orderId ? { id: orderId, keyId: publicKeyId! } : null;
          },
          onOrderReceived: () => console.info("[SubscriptionBilling] Provider order received", {
            correlationId,
            operation: "razorpay.order.create",
          }),
        }));
        await db.subscriptionCheckoutRequest.updateMany({
          where: { id: request.id, status: { in: ["ORDER_CREATING", "OUTCOME_UNKNOWN"] } },
          data: { status: "ORDER_CREATED" },
        });
        return billingJson({
          success: true,
          data: {
            free: false,
            keyId: order.keyId,
            orderId: order.id,
            amount,
            currency,
            invoiceNumber: request.invoice.invoiceNumber,
            description: request.invoice.description || description,
          },
        });
      }
      if (payment.providerOrderId) {
        if (request.status !== "ORDER_CREATED") {
          await db.subscriptionCheckoutRequest.updateMany({
            where: { id: request.id, status: { in: ["ORDER_CREATING", "OUTCOME_UNKNOWN"] } },
            data: { status: "ORDER_CREATED" },
          });
        }
        return billingJson({
          success: true,
          data: {
            free: false,
            reused: true,
            keyId: publicKeyId,
            orderId: payment.providerOrderId,
            amount: Math.round(Number(payment.amount) * 100),
            currency: payment.currency,
            invoiceNumber: request.invoice.invoiceNumber,
            description: request.invoice.description || description,
          },
        });
      }
      if (request.status === "ORDER_CREATING" && request.updatedAt.getTime() > Date.now() - 45_000) {
        throw new BillingIntegrationError(
          "The checkout request is still being processed. Retry this same request shortly.",
          409,
          "CHECKOUT_IN_PROGRESS",
        );
      }
      if (request.status === "ORDER_CREATING") {
        await db.subscriptionCheckoutRequest.updateMany({
          where: { id: request.id, status: "ORDER_CREATING" },
          data: { status: "OUTCOME_UNKNOWN" },
        });
      }
      const recoveredOrderId = await reconcileSubscriptionOrderByReceipt({
        invoiceId: request.invoiceId,
        institutionId: institution.id,
        correlationId,
      });
      if (recoveredOrderId) {
        return billingJson({
          success: true,
          data: {
            free: false,
            reused: true,
            keyId: publicKeyId,
            orderId: recoveredOrderId,
            amount: Math.round(Number(payment.amount) * 100),
            currency: payment.currency,
            invoiceNumber: request.invoice.invoiceNumber,
            description: request.invoice.description || description,
          },
        });
      }
      throw new BillingIntegrationError(
        `Razorpay's order outcome is still being reconciled. Do not retry with a new checkout key; invoice ${request.invoice.invoiceNumber}.`,
        503,
        "ORDER_OUTCOME_UNKNOWN",
      );
    }

    const claimed = await db.subscriptionCheckoutRequest.updateMany({
      where: { id: preparation.checkoutRequestId, status: "READY" },
      data: { status: "ORDER_CREATING" },
    });
    if (claimed.count !== 1) {
      throw new BillingIntegrationError("The checkout request is already being processed.", 409, "CHECKOUT_IN_PROGRESS");
    }

    created = {
      invoiceId: preparation.invoiceId,
      paymentId: preparation.paymentId,
      invoiceNumber: preparation.invoiceNumber,
      checkoutRequestId: preparation.checkoutRequestId,
    };

    const order = await timedOperation(correlationId, "order.provider_and_persist", () => createAndPersistOrder({
      invoiceNumber: preparation.invoiceNumber,
      create: () => createRazorpayOrder({
        amount,
        currency,
        receipt: preparation.invoiceNumber,
        notes: { invoice_id: preparation.invoiceId, institution_id: institution.id },
      }, { correlationId, operation: "razorpay.order.create" }),
      persist: async (orderId) => (await db.payment.updateMany({
        where: {
          id: preparation.paymentId,
          provider,
          status: "PENDING",
          providerOrderId: null,
        },
        data: { providerOrderId: orderId },
      })).count,
      lookup: async () => (await db.payment.findUnique({
        where: { id: preparation.paymentId },
        select: { providerOrderId: true },
      }))?.providerOrderId,
      recover: async () => {
        const orderId = await reconcileSubscriptionOrderByReceipt({
          invoiceId: preparation.invoiceId,
          institutionId: institution.id,
          correlationId,
        });
        return orderId ? { id: orderId, keyId: publicKeyId! } : null;
      },
      onOrderReceived: () => console.info("[SubscriptionBilling] Provider order received", {
        correlationId,
        operation: "razorpay.order.create",
      }),
    }));
    await db.subscriptionCheckoutRequest.updateMany({
      where: { id: preparation.checkoutRequestId, status: { in: ["ORDER_CREATING", "OUTCOME_UNKNOWN"] } },
      data: { status: "ORDER_CREATED" },
    });

    return billingJson({
      success: true,
      data: {
        free: false,
        keyId: order.keyId,
        orderId: order.id,
        amount,
        currency,
        invoiceNumber: preparation.invoiceNumber,
        description: preparation.description,
      },
    }, { headers: { "X-Correlation-ID": correlationId } });
  } catch (error) {
    if (created && error instanceof BillingIntegrationError &&
      ["RAZORPAY_NOT_CONFIGURED", "RAZORPAY_TEST_MODE_REQUIRED"].includes(error.code)) {
      await db.$transaction(async (tx) => {
        await tx.subscriptionCheckoutRequest.updateMany({
          where: { id: created!.checkoutRequestId, status: { in: ["READY", "ORDER_CREATING"] } },
          data: { status: "FAILED" },
        });
        const closed = await tx.payment.updateMany({
          where: { id: created!.paymentId, status: "PENDING", providerOrderId: null },
          data: { status: "FAILED", failureReason: "Razorpay checkout was not configured." },
        });
        if (closed.count === 1) {
          await tx.invoice.updateMany({
            where: { id: created!.invoiceId, status: "ISSUED" },
            data: { status: "VOID" },
          });
        }
      }).catch((cleanupError) => {
        console.error("[SubscriptionBilling] Failed to close an incomplete invoice", {
          correlationId,
          operation: "checkout.cleanup_configuration_failure",
          name: cleanupError instanceof Error ? cleanupError.name : "UnknownError",
        });
      });
    } else if (
      created &&
      error instanceof BillingIntegrationError &&
      ["RAZORPAY_CREDENTIALS_REJECTED", "RAZORPAY_REQUEST_FAILED"].includes(error.code) &&
      error.providerFailure !== undefined &&
      error.providerFailure.upstreamStatus < 500
    ) {
      await db.$transaction(async (tx) => {
        await tx.subscriptionCheckoutRequest.updateMany({
          where: { id: created!.checkoutRequestId, status: "ORDER_CREATING" },
          data: { status: "FAILED" },
        });
        const closed = await tx.payment.updateMany({
          where: { id: created!.paymentId, status: "PENDING", providerOrderId: null },
          data: { status: "FAILED", failureReason: "Razorpay rejected the order request." },
        });
        if (closed.count === 1) {
          await tx.invoice.updateMany({
            where: { id: created!.invoiceId, status: "ISSUED" },
            data: { status: "VOID" },
          });
        }
      }).catch((cleanupError) => {
        console.error("[SubscriptionBilling] Failed to close a rejected order request", {
          correlationId,
          operation: "checkout.cleanup_provider_rejection",
          name: cleanupError instanceof Error ? cleanupError.name : "UnknownError",
        });
      });
    } else if (created) {
      await db.subscriptionCheckoutRequest.updateMany({
        where: { id: created.checkoutRequestId, status: "ORDER_CREATING" },
        data: { status: "OUTCOME_UNKNOWN" },
      }).catch((stateError) => {
        console.error("[SubscriptionBilling] Failed to record uncertain order state", {
          name: stateError instanceof Error ? stateError.name : "UnknownError",
        });
      });
      console.error("[SubscriptionBilling] Order requires reconciliation", {
        correlationId,
        operation: "checkout.record_uncertain_outcome",
        code: error instanceof BillingIntegrationError ? error.code : "UNKNOWN",
      });
    }
    return errorResponse(error, correlationId, requestStartedAt);
  }
}
